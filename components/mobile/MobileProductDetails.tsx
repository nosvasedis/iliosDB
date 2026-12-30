import ProductPhoto from '../products/ProductPhoto';
import Spinner from '../ui/Spinner';
import { ComponentFamilyBadge } from '../catalog/ProductClassificationFilters';
import { StoneFamilyBadge } from '../resources/StoneFamily';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import { formatNumber } from '../../utils/numberFormat';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Product, ProductVariant, Warehouse, Gender, PlatingType } from '../../types';
import { ArrowRightLeft, Box, Camera, ChevronLeft, ChevronRight, Image as ImageIcon, PencilLine, Plus, Share2, Trash2 } from 'lucide-react';
import { formatCurrency, getVariantComponents, transliterateForBarcode } from '../../utils/pricingEngine';
import { SYSTEM_IDS, CLOUDFLARE_WORKER_URL, api, workerAuthHeaders } from '../../lib/supabase';
import { uploadCatalogPhotoWithChoice } from '../../utils/catalogPhotoUpload';
import { ACCEPTED_IMAGE_INPUT_TYPES, prepareUploadSource } from '../../utils/imageHelpers';
import { productsRepository } from '../../features/products/repository';
import { useUI } from '../UIProvider';
import QRCode from 'qrcode';
import { useQueryClient, useQuery } from '@tanstack/react-query';
import { refreshErpProducts } from '../../features/erpCatalog';
import html2canvas from 'html2canvas';
import { APP_ICON_ONLY } from '../../constants';
import { getVariantIndexBySuffix } from '../../features/products/productDetailsViewModels';
import SkuColorizedText from '../SkuColorizedText';
import { FINISH_DOTS } from '../ProductDetails/DetailsHeader';
import { Button, IconButton, PageTabs, SegmentedControl } from '../ui/kit';
import MobileSheet from './MobileSheet';
import {
  inventoryRepository,
  stockSizeOptions,
  summarizeInventorySelectionByWarehouse,
  type InventoryAvailability,
} from '../../features/inventory';
import {
  refreshInventoryAvailability,
  useInventoryAvailability,
} from '../../hooks/api/useInventory';
import { useAuth } from '../AuthContext';
import { QtyStepper, SizeChips, STOCK_INPUT, StockChange } from '../inventory/ui/StockControls';
import ImageZoomLightbox from '../products/ImageZoomLightbox';
import LinkedProductsStrip from '../products/LinkedProductsStrip';
import { useProductQuickViews } from '../products/useProductQuickViews';
import { productToFanItem } from '../products/productFanItems';
import { getLinkedSkus, useProductLinkIndex } from '../../features/products/productLinks';


interface Props {
  product: Product;
  onClose: () => void;
  warehouses: Warehouse[];
  setPrintItems?: (items: { product: Product; variant?: ProductVariant; quantity: number, size?: string, format?: 'standard' | 'simple' | 'retail' }[]) => void;
  initialVariantSuffix?: string;
}

const GENDER_LABELS: Record<string, string> = {
    [Gender.Men]: 'Ανδρικό',
    [Gender.Women]: 'Γυναικείο',
    [Gender.Unisex]: 'Unisex'
};

const PLATING_LABELS: Record<string, string> = {
    [PlatingType.None]: 'Λουστρέ',
    [PlatingType.GoldPlated]: 'Επίχρυσο',
    [PlatingType.TwoTone]: 'Δίχρωμο',
    [PlatingType.Platinum]: 'Επιπλατινωμένο'
};

const FIELD_LABEL = 'mb-1.5 block text-xs font-semibold text-slate-600';

// Proxy helper to fetch images through Cloudflare and return Base64 for Canvas stability
const toBase64 = async (url: string): Promise<string | null> => {
    try {
        let fetchUrl = url;
        if (url.includes('r2.dev')) {
            const filename = url.split('/').pop();
            if (filename) {
                fetchUrl = `${CLOUDFLARE_WORKER_URL}/${filename}`;
            }
        }
        const response = await fetch(fetchUrl, { method: 'GET', mode: 'cors', cache: 'no-cache' });
        if (!response.ok) throw new Error('Network response failed');
        const blob = await response.blob();
        return new Promise((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result as string);
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(blob);
        });
    } catch (e) {
        console.warn("Base64 conversion failed", e);
        return null; 
    }
};

export default function MobileProductDetails({ product, onClose, warehouses, setPrintItems, initialVariantSuffix }: Props) {
  const { showToast, confirm } = useUI();
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const canTransfer = isAdmin || profile?.role === 'user';
  const queryClient = useQueryClient();
  const [showShareModal, setShowShareModal] = useState(false);
  const [shareTab, setShareTab] = useState<'card' | 'qr'>('card');
  const [showFullImage, setShowFullImage] = useState(false);
  const [activeTab, setActiveTab] = useState<'info' | 'stock'>('info'); 
  
  const { data: materials } = useQuery({ queryKey: ['materials'], queryFn: api.getMaterials });
  const { data: allProducts } = useQuery({ queryKey: ['products'], queryFn: api.getProducts });
  const { data: molds } = useQuery({ queryKey: ['molds'], queryFn: api.getMolds });
  const availabilityQuery = useInventoryAvailability();

  // Συνδεδεμένα Προϊόντα: a set-mate opens as another card stacked on top (back returns here).
  const [linkedView, setLinkedView] = useState<Product | null>(null);
  const linkIndex = useProductLinkIndex(allProducts);
  const productsBySku = useMemo(() => new Map((allProducts || []).map((item) => [item.sku, item])), [allProducts]);
  const linkedProducts = useMemo(
      () => getLinkedSkus(product.sku, linkIndex).map((sku) => productsBySku.get(sku)).filter((item): item is Product => !!item),
      [product.sku, linkIndex, productsBySku],
  );
  const quickViews = useProductQuickViews<Product>({
      index: linkIndex,
      productsBySku,
      toFanItem: productToFanItem,
      onOpenProduct: setLinkedView,
  });

  const [transferModal, setTransferModal] = useState<{ sourceId: string; targetId: string; sizeInfo: string; qty: number; reason: string } | null>(null);
  const [adjustModal, setAdjustModal] = useState<{ warehouseId: string; type: 'add' | 'set' | 'remove'; sizeInfo: string; qty: number; reason: string } | null>(null);
  const [stockMutationPending, setStockMutationPending] = useState(false);
  
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [isDeletingImage, setIsDeletingImage] = useState(false);
  const [showImageMenu, setShowImageMenu] = useState(false);
  useRestartDraft('Απόθεμα SKU', { transferModal, adjustModal }, { busy: stockMutationPending || isUploadingImage || isDeletingImage, identity: product.sku });
  const [localImageUrl, setLocalImageUrl] = useState<string | null>(product.image_url);

  const imageInputRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [cardImageBase64, setCardImageBase64] = useState<string | null>(null);
  const [logoBase64, setLogoBase64] = useState<string | null>(null);

  const variants = product.variants || [];
  const sortedVariants = useMemo(() => {
      return [...variants].sort((a, b) => {
          const score = (s: string) => {
              if (s === '' || s === 'P') return 1;
              if (s === 'X') return 2;
              return 3;
          };
          return score(a.suffix) - score(b.suffix);
      });
  }, [product.variants]);
  const [variantIndex, setVariantIndex] = useState(() => getVariantIndexBySuffix(sortedVariants, initialVariantSuffix));
  const activeVariant = sortedVariants[variantIndex] || null;

  useEffect(() => {
      setVariantIndex(getVariantIndexBySuffix(sortedVariants, initialVariantSuffix));
  }, [product.sku, initialVariantSuffix, sortedVariants]);

  useEffect(() => {
      const sku = `${product.sku}${activeVariant?.suffix || ''}`;
      const safeSku = transliterateForBarcode(sku);
      QRCode.toDataURL(safeSku, { margin: 1, width: 200, color: { dark: '#060b00', light: '#ffffff' } })
          .then(url => setQrDataUrl(url))
          .catch(err => console.error(err));
  }, [product.sku, activeVariant]);

  useEffect(() => {
      if (showShareModal) {
          if (product.image_url) {
              setCardImageBase64(null); 
              toBase64(product.image_url).then(base64 => { if (base64) setCardImageBase64(base64); });
          }
          if (APP_ICON_ONLY) {
              toBase64(APP_ICON_ONLY).then(base64 => { if (base64) setLogoBase64(base64); });
          }
      }
  }, [showShareModal, product.image_url]);

  const nextVariant = (e?: React.MouseEvent) => {
      e?.stopPropagation();
      if (sortedVariants.length > 0) {
          setVariantIndex((prev) => (prev + 1) % sortedVariants.length);
      }
  };
  const prevVariant = (e?: React.MouseEvent) => {
      e?.stopPropagation();
      if (sortedVariants.length > 0) {
          setVariantIndex((prev) => (prev - 1 + sortedVariants.length) % sortedVariants.length);
      }
  };
  
  const displayGender = GENDER_LABELS[product.gender] || product.gender;
  const displayPrice = activeVariant ? (activeVariant.selling_price || 0) : (product.selling_price || 0);
  const displayLabel = activeVariant ? (activeVariant.description || '') : product.category;
  const displaySku = `${product.sku}${activeVariant?.suffix || ''}`;
  const inventoryByWarehouse = useMemo(() => {
      const summaries = summarizeInventorySelectionByWarehouse(
          availabilityQuery.data || [],
          product.sku,
          activeVariant?.suffix || '',
      );
      return new Map(summaries.map((summary) => [summary.warehouseId, summary]));
  }, [availabilityQuery.data, product.sku, activeVariant?.suffix]);

  const stockForWarehouse = (warehouseId: string) => inventoryByWarehouse.get(warehouseId) || {
      warehouseId,
      warehouseName: warehouses.find((warehouse) => warehouse.id === warehouseId)?.name || '',
      onHand: 0,
      reserved: 0,
      available: 0,
  };

  const variantDetails = useMemo(() => getVariantComponents(activeVariant?.suffix || '', product.gender, activeVariant?.description), [activeVariant, product.gender]);
  const displayPlating = variantDetails.finish.name || PLATING_LABELS[product.plating_type] || product.plating_type;

  // Clean description for QR section: Removes the plating name if it's redundant
  const qrDescription = useMemo(() => {
      if (variantDetails.stone.name) return variantDetails.stone.name;
      
      if (activeVariant) {
          let d = activeVariant.description || '';
          // Remove plating name from start if present (case insensitive)
          const finishRegex = new RegExp(`^${displayPlating}`, 'i');
          d = d.replace(finishRegex, '').trim();
          // Remove leading hyphens/spaces
          d = d.replace(/^[-\s]+/, '');
          
          if (d) return d;
      }
      return product.category;
  }, [variantDetails, activeVariant, displayPlating, product.category]);

  const activeTechData = useMemo(() => {
      const suffix = activeVariant?.suffix || '';
      const { finish } = getVariantComponents(suffix, product.gender);
      const isGoldOrPlat = ['X', 'H'].includes(finish.code) || (!suffix && (product.plating_type === PlatingType.GoldPlated || product.plating_type === PlatingType.Platinum));
      const isTwoTone = finish.code === 'D' || (!suffix && product.plating_type === PlatingType.TwoTone);
      return {
          technician: product.labor.technician_cost,
          setter: product.labor.setter_cost,
          casting: product.labor.casting_cost,
          plating: isGoldOrPlat ? product.labor.plating_cost_x : (isTwoTone ? product.labor.plating_cost_d : 0)
      };
  }, [product, activeVariant]);

  const handleImageUpdate = async (e: React.ChangeEvent<HTMLInputElement>) => {
      if (e.target.files && e.target.files[0]) {
          const file = e.target.files[0];
          setIsUploadingImage(true);
          try {
              const compressedBlob = await prepareUploadSource(file);
              const publicUrl = await uploadCatalogPhotoWithChoice(compressedBlob, product.sku, confirm);
              if (publicUrl) {
                  await productsRepository.updateProductImage(product.sku, publicUrl);
                  setLocalImageUrl(publicUrl);
                  await refreshErpProducts(queryClient, [product.sku]);
                  showToast("Η φωτογραφία ενημερώθηκε.", "success");
              }
          } catch (error) {
              console.error(error);
              showToast("Σφάλμα κατά την ενημέρωση φωτογραφίας.", "error");
          } finally {
              setIsUploadingImage(false);
              // Reset the input so the same file can be re-selected if needed
              e.target.value = '';
          }
      }
  };

  const handleDeleteImage = async () => {
      if (!localImageUrl) return;

      const confirmed = await confirm({
          title: 'Διαγραφή Φωτογραφίας',
          message: 'Είστε σίγουροι ότι θέλετε να διαγράψετε τη φωτογραφία; Η εικόνα θα διαγραφεί και από τον αποθηκευτικό χώρο.',
          confirmText: 'Διαγραφή',
          isDestructive: true
      });
      if (!confirmed) return;

      setIsDeletingImage(true);
      try {
          const urlParts = localImageUrl.split('/');
          const fileName = urlParts[urlParts.length - 1];
          // The product first: removing the file first would leave a broken photo if this step failed.
          await productsRepository.updateProductImage(product.sku, null);
          setLocalImageUrl(null);
          const response = await fetch(`${CLOUDFLARE_WORKER_URL}/${fileName}`, {
              method: 'DELETE',
              headers: { ...(await workerAuthHeaders()) }
          }).catch((error) => { console.warn('The unused photo file was not removed:', error); return null; });
          if (response && !response.ok) console.warn('The unused photo file was not removed:', response.status);
          await refreshErpProducts(queryClient, [product.sku]);
          showToast("Η φωτογραφία διαγράφηκε επιτυχώς.", "success");
          setShowImageMenu(false);
      } catch (error) {
          console.error('Error deleting image:', error);
          showToast("Σφάλμα κατά τη διαγραφή της φωτογραφίας.", "error");
      } finally {
          setIsDeletingImage(false);
      }
  };

  const handleShare = async () => {
      if (!cardRef.current && shareTab === 'card') return;
      setIsGenerating(true);
      try {
          let blob: Blob | null = null;
          if (shareTab === 'card' && cardRef.current) {
              await new Promise(r => setTimeout(r, 400)); 
              const canvas = await html2canvas(cardRef.current, {
                  scale: 3, 
                  useCORS: true, 
                  backgroundColor: '#ffffff',
                  logging: false,
                  allowTaint: true
              });
              blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.98));
          } else if (shareTab === 'qr' && qrDataUrl) {
              const res = await fetch(qrDataUrl);
              blob = await res.blob();
          }

          if (!blob) throw new Error("Generation failed");
          const file = new File([blob], `${displaySku}.jpg`, { type: 'image/jpeg' });

          if (navigator.canShare && navigator.canShare({ files: [file] })) {
              await navigator.share({
                  files: [file],
                  title: displaySku,
                  text: shareTab === 'card' ? `${displaySku} - ${displayLabel}` : undefined
              });
          } else {
              const url = URL.createObjectURL(blob);
              const link = document.createElement('a');
              link.href = url;
              link.download = `${displaySku}.jpg`;
              link.click();
              URL.revokeObjectURL(url);
              showToast("Αποθηκεύτηκε στη συσκευή.", "success");
          }
      } catch (err: any) {
          showToast("Σφάλμα κοινοποίησης.", "error");
      } finally {
          setIsGenerating(false);
      }
  };

  // ... (Adjust/Transfer Handlers remain the same)
  // Size is optional: '' is the «Χωρίς μέγεθος» bucket; sized buckets are shown when they exist.
  const sizeCountsFor = (warehouseId: string) => {
      const counts: Record<string, number> = {};
      (availabilityQuery.data || [])
          .filter((row) => row.productSku === product.sku && row.variantSuffix === (activeVariant?.suffix || '') && row.warehouseId === warehouseId)
          .forEach((row) => { counts[row.sizeInfo] = (counts[row.sizeInfo] || 0) + row.onHand; });
      return counts;
  };

  const handleAdjustStock = async () => {
      if (!adjustModal || stockMutationPending) return;
      const { warehouseId, type, qty } = adjustModal;
      const finalQty = type === 'remove' ? -qty : qty;
      const currentRow = (availabilityQuery.data || []).find((row) => (
          row.productSku === product.sku
          && row.variantSuffix === (activeVariant?.suffix || '')
          && row.sizeInfo === adjustModal.sizeInfo
          && row.warehouseId === warehouseId
      ));
      const expectedOnHand = type === 'set'
          ? qty
          : Number(currentRow?.onHand || 0) + finalQty;
      let mutationCommitted = false;
      setStockMutationPending(true);
      try {
          await inventoryRepository.adjustStock({
              productSku: product.sku,
              variantSuffix: activeVariant?.suffix || '',
              sizeInfo: adjustModal.sizeInfo,
              warehouseId,
              mode: type === 'set' ? 'set' : 'delta',
              quantity: type === 'set' ? qty : finalQty,
              reason: adjustModal.reason,
          });
          mutationCommitted = true;
          const confirmedRows = await refreshInventoryAvailability(queryClient);
          const confirmedRow = confirmedRows.find((row) => (
              row.productSku === product.sku
              && row.variantSuffix === (activeVariant?.suffix || '')
              && row.sizeInfo === adjustModal.sizeInfo
              && row.warehouseId === warehouseId
          ));
          // A complete reading leaves out the balances that are zero.
          if (Number(confirmedRow?.onHand || 0) !== expectedOnHand) {
              throw new Error('Η νέα ποσότητα δεν επιβεβαιώθηκε από το κανονικό υπόλοιπο.');
          }
          showToast("Η διόρθωση αποθέματος καταχωρίστηκε και το υπόλοιπο ενημερώθηκε.", "success");
          setAdjustModal(null);
      } catch (e: any) {
          showToast(
              mutationCommitted
                  ? "Η καταχώριση ολοκληρώθηκε στη βάση, αλλά η ανανεωμένη ποσότητα δεν επιβεβαιώθηκε στην οθόνη. Το απόθεμα ενδέχεται να έχει μεταβληθεί· πατήστε «Ανανέωση» πριν επαναλάβετε την ενέργεια."
                  : (e?.message || "Η διόρθωση δεν ολοκληρώθηκε. Δεν πραγματοποιήθηκε καμία μεταβολή."),
              "error",
          );
      } finally {
          setStockMutationPending(false);
      }
  };

  const handleTransferStock = async () => {
      if (!transferModal || stockMutationPending) return;
      const { sourceId, targetId, qty } = transferModal;
      if (sourceId === targetId) return;
      const identityMatches = (row: InventoryAvailability, warehouseId: string) => (
          row.productSku === product.sku
          && row.variantSuffix === (activeVariant?.suffix || '')
          && row.sizeInfo === transferModal.sizeInfo
          && row.warehouseId === warehouseId
      );
      const sourceBefore = (availabilityQuery.data || []).find((row) => identityMatches(row, sourceId));
      const targetBefore = (availabilityQuery.data || []).find((row) => identityMatches(row, targetId));
      let mutationCommitted = false;
      setStockMutationPending(true);
      try {
          await inventoryRepository.transferStock({
              productSku: product.sku,
              variantSuffix: activeVariant?.suffix || '',
              sizeInfo: transferModal.sizeInfo,
              sourceWarehouseId: sourceId,
              destinationWarehouseId: targetId,
              quantity: qty,
              reason: transferModal.reason,
          });
          mutationCommitted = true;
          const confirmedRows = await refreshInventoryAvailability(queryClient);
          const sourceAfter = confirmedRows.find((row) => identityMatches(row, sourceId));
          const targetAfter = confirmedRows.find((row) => identityMatches(row, targetId));
          const sourceConfirmed = Number(sourceAfter?.onHand || 0) === Number(sourceBefore?.onHand || 0) - qty;
          const targetConfirmed = Number(targetAfter?.onHand || 0) === Number(targetBefore?.onHand || 0) + qty;
          if (!sourceConfirmed || !targetConfirmed) {
              throw new Error('Τα νέα υπόλοιπα της ενδοδιακίνησης δεν επιβεβαιώθηκαν.');
          }
          showToast("Η ενδοδιακίνηση ολοκληρώθηκε και τα υπόλοιπα ενημερώθηκαν.", "success");
          setTransferModal(null);
      } catch (e: any) {
          showToast(
              mutationCommitted
                  ? "Η ενδοδιακίνηση ολοκληρώθηκε στη βάση, αλλά τα ανανεωμένα υπόλοιπα δεν επιβεβαιώθηκαν στην οθόνη. Πατήστε «Ανανέωση» πριν επαναλάβετε την ενέργεια."
                  : (e?.message || "Η ενδοδιακίνηση δεν ολοκληρώθηκε. Δεν πραγματοποιήθηκε καμία μεταβολή."),
              "error",
          );
      } finally {
          setStockMutationPending(false);
      }
  };

  /** The size shown in a stock window, as it is now in one warehouse. */
  const onHandOf = (warehouseId: string, sizeInfo: string) => sizeCountsFor(warehouseId)[sizeInfo] || 0;

  const closeStockModal = async (reason: string, close: () => void) => {
      if (stockMutationPending) return;
      if (reason.trim() && !await confirm({
          title: 'Κλείσιμο χωρίς καταχώριση',
          message: 'Τα στοιχεία που συμπληρώσατε θα χαθούν.',
          confirmText: 'Κλείσιμο',
          isDestructive: true,
      })) return;
      close();
  };

  const renderStockRow = (whId: string, label: string) => {
      const { onHand, reserved, available } = stockForWarehouse(whId);
      return (
      <li key={whId} className="flex items-center gap-2 py-3 pl-4 pr-2">
          <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-slate-900">{label}</div>
              <div className="mt-0.5 text-sm text-slate-600">
                  Διαθέσιμο: <strong className={`font-semibold tabular-nums ${available > 0 ? 'text-emerald-700' : 'text-slate-900'}`}>{formatNumber(available)}</strong>
              </div>
              <div className="flex flex-wrap gap-x-2 text-xs tabular-nums text-slate-500">
                  <span>Φυσικό: {formatNumber(onHand)}</span>
                  <span className={reserved > 0 ? 'font-medium text-amber-700' : ''}>Δεσμευμένο: {formatNumber(reserved)}</span>
              </div>
          </div>
          <div className="flex shrink-0">
              {isAdmin && <IconButton size="lg" icon={Plus} label={`Προσθήκη αποθέματος στην ${label}`} onClick={() => setAdjustModal({ warehouseId: whId, type: 'add', sizeInfo: '', qty: 1, reason: '' })} />}
              {canTransfer && <IconButton size="lg" icon={ArrowRightLeft} label={`Ενδοδιακίνηση από ${label}`} onClick={() => setTransferModal({ sourceId: whId, targetId: warehouses.find(w => w.id !== whId)?.id || '', sizeInfo: '', qty: 1, reason: '' })} disabled={available <= 0} />}
              {isAdmin && <IconButton size="lg" icon={PencilLine} label={`Διόρθωση αποθέματος στην ${label}`} onClick={() => setAdjustModal({ warehouseId: whId, type: 'set', sizeInfo: '', qty: sizeCountsFor(whId)[''] || 0, reason: '' })} />}
          </div>
      </li>
      );
  };

  const adjustBefore = adjustModal ? onHandOf(adjustModal.warehouseId, adjustModal.sizeInfo) : 0;
  const adjustAfter = !adjustModal ? 0 : adjustModal.type === 'set' ? adjustModal.qty : adjustBefore + (adjustModal.type === 'remove' ? -adjustModal.qty : adjustModal.qty);

  return (
    <>
      <MobileSheet
          tall
          bodyClassName=""
          onClose={onClose}
          title={<SkuColorizedText sku={product.sku} suffix={activeVariant?.suffix || ''} gender={product.gender} masterClassName="text-slate-900" />}
          description={`${product.category} · ${displayGender}`}
          actions={<IconButton icon={Share2} label="Κοινοποίηση" onClick={() => { setShowShareModal(true); setShareTab('card'); }} />}
      >
          <div className="relative h-72 bg-white">
              {localImageUrl ? (
                  <button type="button" aria-label="Μεγέθυνση φωτογραφίας" onClick={() => setShowFullImage(true)} className="block h-full w-full">
                      <img src={localImageUrl} className="h-full w-full object-contain" alt={product.sku} />
                  </button>
              ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-slate-50 text-sm text-slate-500">
                      <ImageIcon size={36} strokeWidth={1.5} className="text-slate-400" aria-hidden />
                      Χωρίς φωτογραφία
                  </div>
              )}
              <Button
                  icon={isUploadingImage ? undefined : Camera}
                  className="absolute bottom-3 right-3 h-11"
                  onClick={() => {
                      if (isUploadingImage) return;
                      if (localImageUrl) setShowImageMenu(true);
                      else imageInputRef.current?.click();
                  }}
                  disabled={isUploadingImage}
              >
                  {isUploadingImage ? <><Spinner size={16} aria-hidden /> Μεταφόρτωση…</> : localImageUrl ? 'Αλλαγή' : 'Προσθήκη φωτογραφίας'}
              </Button>
              <input ref={imageInputRef} type="file" accept={ACCEPTED_IMAGE_INPUT_TYPES} className="hidden" onChange={handleImageUpdate} disabled={isUploadingImage} />
          </div>

          {variants.length > 0 && (
              <div role="group" aria-label="Παραλλαγή" className="flex min-h-14 items-center border-t border-slate-200">
                  <button type="button" onClick={prevVariant} disabled={variants.length < 2} className="grid h-14 w-14 shrink-0 place-items-center text-slate-600 active:bg-slate-100 disabled:opacity-30" aria-label="Προηγούμενη παραλλαγή">
                      <ChevronLeft size={20} aria-hidden />
                  </button>
                  <div className="flex min-w-0 flex-1 items-center justify-center gap-2 py-2" aria-live="polite">
                      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${FINISH_DOTS[variantDetails.finish.code] || FINISH_DOTS['']}`} aria-hidden />
                      <span className="min-w-0 text-sm font-semibold leading-tight text-slate-900">{activeVariant?.description || 'Βασικό'}</span>
                      <span className="shrink-0 text-xs tabular-nums text-slate-500">{formatNumber(variantIndex + 1)}/{formatNumber(variants.length)}</span>
                  </div>
                  <button type="button" onClick={nextVariant} disabled={variants.length < 2} className="grid h-14 w-14 shrink-0 place-items-center text-slate-600 active:bg-slate-100 disabled:opacity-30" aria-label="Επόμενη παραλλαγή">
                      <ChevronRight size={20} aria-hidden />
                  </button>
              </div>
          )}

          <dl className="grid grid-cols-3 divide-x divide-slate-200 border-y border-slate-200 bg-slate-50 px-1 py-3">
              <div className="min-w-0 px-3">
                  <dt className="text-xs text-slate-500">Τιμή</dt>
                  <dd className={`text-base font-semibold tabular-nums ${displayPrice > 0 ? 'text-slate-900' : 'text-amber-700'}`}>{displayPrice > 0 ? formatCurrency(displayPrice) : 'Χωρίς τιμή'}</dd>
              </div>
              <div className="min-w-0 px-3">
                  <dt className="text-xs text-slate-500">Βάρος</dt>
                  <dd className="text-base font-semibold tabular-nums text-slate-900">{formatNumber(product.weight_g)}g</dd>
              </div>
              <div className="min-w-0 px-3">
                  <dt className="text-xs text-slate-500">Φινίρισμα</dt>
                  <dd className="text-sm font-semibold leading-6 text-slate-900 wrap-break-word">{displayPlating}</dd>
              </div>
          </dl>

          <PageTabs<'info' | 'stock'>
              label="Ενότητες προϊόντος"
              className="sticky top-0 z-10 bg-white px-4 [&>button]:h-12"
              value={activeTab}
              options={[{ value: 'info', label: 'Στοιχεία' }, { value: 'stock', label: 'Απόθεμα' }]}
              onChange={setActiveTab}
          />

          {activeTab === 'stock' && (
              <section aria-label="Απόθεμα ανά αποθήκη">
                  {availabilityQuery.isLoading ? (
                      <div className="flex items-center justify-center gap-2 p-8 text-sm text-slate-500" role="status">
                          <Spinner size={18} aria-hidden="true"/> Φόρτωση υπολοίπων…
                      </div>
                  ) : availabilityQuery.isError ? (
                      <div className="m-4 rounded-xl bg-red-50 p-4 text-sm text-red-800" role="alert">
                          <p className="font-semibold">Τα υπόλοιπα αποθέματος δεν φορτώθηκαν. Δεν εμφανίζονται προσωρινά ποσότητες, ώστε να μην παρουσιαστούν παλιά στοιχεία.</p>
                          <Button className="mt-3 h-11" onClick={() => availabilityQuery.refetch()}>Ανανέωση υπολοίπων</Button>
                      </div>
                  ) : (
                      <>
                          <ul className="divide-y divide-slate-100 border-b border-slate-100">
                              {renderStockRow(
                                  SYSTEM_IDS.CENTRAL,
                                  warehouses.find((warehouse) => warehouse.id === SYSTEM_IDS.CENTRAL)?.name || 'Κεντρική Αποθήκη',
                              )}
                              {renderStockRow(
                                  SYSTEM_IDS.SHOWROOM,
                                  warehouses.find((warehouse) => warehouse.id === SYSTEM_IDS.SHOWROOM)?.name || 'Δειγματολόγιο',
                              )}
                              {warehouses.filter(w => !w.is_system).map(w => renderStockRow(w.id, w.name))}
                          </ul>
                          {availabilityQuery.isFetching && (
                              <p className="flex items-center gap-2 px-4 py-3 text-xs text-slate-500" role="status">
                                  <Spinner size={14} aria-hidden /> Ανανέωση υπολοίπων…
                              </p>
                          )}
                      </>
                  )}
              </section>
          )}

          {activeTab === 'info' && (
              <div className="space-y-6 px-4 pt-4">
                  {linkedProducts.length > 0 && (
                      <LinkedProductsStrip
                          title="Συνδεδεμένα Προϊόντα"
                          onOpenFan={(anchor) => quickViews.openLinks(product.sku, anchor)}
                          items={linkedProducts.map((item) => {
                              const available = item.available_qty ?? item.stock_qty ?? 0;
                              return {
                                  sku: item.sku,
                                  suffix: '',
                                  imageUrl: item.image_url,
                                  gender: item.gender,
                                  aside: <span className={available > 0 ? 'text-emerald-700' : 'text-slate-500'}>{available > 0 ? `${formatNumber(available)} διαθ.` : 'Χωρίς στοκ'}</span>,
                                  onSelect: () => setLinkedView(item),
                              };
                          })}
                      />
                  )}

                  <section>
                      <h3 className="text-sm font-semibold text-slate-900">Συνταγή / Υλικά</h3>
                      {product.recipe.length > 0 ? (
                          <ul className="mt-1 divide-y divide-slate-100">
                              {product.recipe.map((r, idx) => {
                                  if (r.type === 'component') {
                                      const comp = allProducts?.find(p => p.sku === r.sku);
                                      const compDescription = comp?.description || comp?.category || '';
                                      const compImage = comp?.image_url || null;
                                      return (
                                          <li key={idx} className="flex items-center gap-3 py-2.5">
                                              <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                                                  {compImage
                                                      ? <ProductPhoto sku={comp.sku} src={compImage} alt={r.sku} className="h-full w-full object-cover" />
                                                      : <Box size={16} className="text-slate-400" aria-hidden />}
                                              </span>
                                              <div className="min-w-0 flex-1">
                                                  <div className="flex flex-wrap items-center gap-1.5">
                                                      <span className="font-mono text-sm font-semibold text-slate-900">{r.sku}</span>
                                                      {comp && <ComponentFamilyBadge product={comp} />}
                                                  </div>
                                                  {compDescription ? <div className="mt-0.5 line-clamp-2 text-xs leading-snug text-slate-500">{compDescription}</div> : null}
                                              </div>
                                              <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-700">×{formatNumber(r.quantity)}</span>
                                          </li>
                                      );
                                  }
                                  const material = materials?.find(m => m.id === r.id);
                                  const name = material?.name || r.id;
                                  return (
                                      <li key={idx} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                                          <div className="min-w-0 flex-1">
                                              <div className="font-medium text-slate-900 wrap-break-word">{name}</div>
                                              {material && <StoneFamilyBadge material={material} />}
                                              {material?.description?.trim() ? (
                                                  <p className="mt-0.5 whitespace-pre-wrap text-xs leading-relaxed text-slate-500 wrap-break-word">{material.description}</p>
                                              ) : null}
                                          </div>
                                          <span className="shrink-0 font-semibold tabular-nums text-slate-700">×{formatNumber(r.quantity)}</span>
                                      </li>
                                  );
                              })}
                          </ul>
                      ) : <p className="mt-1 text-sm text-slate-500">Χωρίς υλικά.</p>}
                  </section>

                  <section className="border-t border-slate-200 pt-5">
                      <h3 className="text-sm font-semibold text-slate-900">Λάστιχα</h3>
                      {product.molds.length > 0 ? (
                          <ul className="mt-1 divide-y divide-slate-100">
                              {product.molds.map((m, idx) => {
                                  const moldInfo = molds?.find(md => md.code === m.code);
                                  const moldDescription = moldInfo?.description || '';
                                  return (
                                      <li key={idx} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                                          <div className="min-w-0 flex-1">
                                              <span className="font-mono font-semibold text-slate-900">{m.code}</span>
                                              {moldInfo?.location ? <span className="ml-2 text-xs text-slate-500">{moldInfo.location}</span> : null}
                                              {moldDescription.trim() ? (
                                                  <p className="mt-0.5 whitespace-pre-wrap text-xs leading-relaxed text-slate-500 wrap-break-word">{moldDescription}</p>
                                              ) : null}
                                          </div>
                                          <span className="shrink-0 font-semibold tabular-nums text-slate-700">×{formatNumber(m.quantity)}</span>
                                      </li>
                                  );
                              })}
                          </ul>
                      ) : <p className="mt-1 text-sm text-slate-500">Χωρίς λάστιχα.</p>}
                  </section>

                  <section className="border-t border-slate-200 pt-5">
                      <h3 className="text-sm font-semibold text-slate-900">Εργατικά (Εκτίμηση)</h3>
                      <dl className="mt-1 divide-y divide-slate-100 text-sm">
                          {[
                              { label: 'Τεχνίτης', value: `${formatNumber(activeTechData.technician)}€` },
                              { label: 'Καρφωτής', value: `${formatNumber(activeTechData.setter)}€` },
                              { label: 'Χύτευση', value: `${formatNumber(activeTechData.casting)}€` },
                              { label: 'Επιμετάλλωση', value: activeTechData.plating > 0 ? `${formatNumber(activeTechData.plating)}€` : '—' },
                          ].map((line) => (
                              <div key={line.label} className="flex justify-between gap-3 py-2.5">
                                  <dt className="text-slate-500">{line.label}</dt>
                                  <dd className="font-semibold tabular-nums text-slate-900">{line.value}</dd>
                              </div>
                          ))}
                      </dl>
                  </section>
              </div>
          )}
      </MobileSheet>

      {showFullImage && (localImageUrl || product.image_url) && (
          <ImageZoomLightbox imageUrl={(localImageUrl || product.image_url)!} sku={product.sku} onClose={() => setShowFullImage(false)} />
      )}

      {quickViews.element}

      {linkedView && (
          <MobileProductDetails
              key={linkedView.sku}
              product={linkedView}
              onClose={() => setLinkedView(null)}
              warehouses={warehouses}
              setPrintItems={setPrintItems}
          />
      )}

      {showImageMenu && localImageUrl && (
          <MobileSheet title="Φωτογραφία προϊόντος" layer="z-150" onClose={() => setShowImageMenu(false)} closeDisabled={isDeletingImage} bodyClassName="py-2">
              <button
                  type="button"
                  onClick={() => { setShowImageMenu(false); imageInputRef.current?.click(); }}
                  disabled={isDeletingImage}
                  className="flex min-h-14 w-full items-center gap-3 px-5 text-left text-base font-medium text-slate-900 active:bg-slate-50 disabled:opacity-50"
              >
                  <Camera size={20} className="text-slate-500" aria-hidden /> Αλλαγή / Νέα φωτογραφία
              </button>
              <button
                  type="button"
                  onClick={handleDeleteImage}
                  disabled={isDeletingImage}
                  className="flex min-h-14 w-full items-center gap-3 border-t border-slate-100 px-5 text-left text-base font-medium text-red-700 active:bg-red-50 disabled:opacity-50"
              >
                  {isDeletingImage ? <Spinner size={20} aria-hidden /> : <Trash2 size={20} aria-hidden />} Διαγραφή φωτογραφίας
              </button>
          </MobileSheet>
      )}

      {showShareModal && (
          <MobileSheet
              title="Κοινοποίηση"
              layer="z-110"
              onClose={() => setShowShareModal(false)}
              bodyClassName="flex flex-col items-center gap-5 bg-slate-100 px-5 py-5"
              footer={(
                  <Button variant="primary" size="lg" icon={isGenerating ? undefined : Share2} className="w-full" onClick={handleShare} disabled={isGenerating}>
                      {isGenerating ? <><Spinner size={18} aria-hidden /> Δημιουργία…</> : navigator.share ? 'Κοινοποίηση' : 'Λήψη Εικόνας'}
                  </Button>
              )}
          >
              <SegmentedControl<'card' | 'qr'>
                  label="Τι θα κοινοποιηθεί"
                  className="[&>button]:h-9! [&>button]:px-6"
                  value={shareTab}
                  options={[{ value: 'card', label: 'Κάρτα' }, { value: 'qr', label: 'QR' }]}
                  onChange={setShareTab}
              />
              {shareTab === 'card' ? (
                /* REDESIGNED PROFESSIONAL PRODUCT CARD - COMPACT SQUARE STYLE */
                <div 
                  ref={cardRef}
                  className="bg-white rounded-[24px] shadow-2xl overflow-hidden w-[320px] border-4 border-white flex flex-col relative font-sans"
                  style={{ aspectRatio: '1/1.1' }}
                >
                    {/* Decorative Background Accent */}
                    <div className="absolute top-0 left-0 right-0 h-32 bg-linear-to-b from-emerald-50/50 to-transparent pointer-events-none" />

                    {/* Header */}
                    <div className="flex justify-between items-center p-5 pb-2 relative z-10">
                        <div className="flex items-center gap-2">
                            {/* Logo */}
                            <div className="w-6 h-6 shrink-0">
                                {logoBase64 ? <img src={logoBase64} className="w-full h-full object-contain" /> : <div className="w-6 h-6 bg-[#060b00] rounded-full"/>}
                            </div>
                            <div className="flex flex-col">
                                <span className="font-bold text-[#060b00] text-xs leading-none tracking-tight">Ilios Kosmima</span>
                                <span className="text-[7px] font-medium text-amber-600 uppercase tracking-widest leading-none mt-0.5">ΠΑΡΑΓΩΓΗ</span>
                            </div>
                        </div>
                        {displayPrice > 0 && (
                            <div className="flex flex-col items-end">
                                <span className="text-lg font-black text-[#060b00] leading-none">{formatCurrency(displayPrice)}</span>
                            </div>
                        )}
                    </div>

                    {/* Hero Image Section */}
                    <div className="w-full flex-1 flex items-center justify-center px-4 relative z-10 min-h-0">
                        <div className="w-full h-full relative flex items-center justify-center">
                            {cardImageBase64 ? (
                                <img src={cardImageBase64} className="max-w-full max-h-full object-contain drop-shadow-xl" alt="Product" />
                            ) : (
                                <div className="w-full h-full flex items-center justify-center text-slate-300">
                                    {product.image_url ? <img src={product.image_url} className="max-w-[80%] max-h-[80%] object-contain" crossOrigin="anonymous" alt="Fallback" /> : <ImageIcon size={40} className="opacity-20"/>}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Details Content - Gold Border Top */}
                    <div className="px-5 pb-5 pt-3 relative z-10">
                        <div className="flex justify-between items-end mb-3">
                            <div>
                                <h1 className="text-2xl font-black text-[#060b00] leading-none tracking-tight">{displaySku}</h1>
                                <p className="text-[10px] font-bold text-slate-500 mt-1 capitalize">{product.category}</p>
                            </div>
                            {/* Pill Box - Fixed Alignment */}
                            <div className="flex items-center justify-center">
                                 <span className="bg-emerald-50 border border-emerald-100 text-emerald-800 text-[9px] font-bold px-2.5 h-5 flex items-center justify-center rounded-full capitalize shadow-xs pb-px">
                                    {displayGender}
                                 </span>
                            </div>
                        </div>
                        
                        {/* Specs Grid with Gold Accents */}
                        <div className="grid grid-cols-2 gap-2">
                            <div className="bg-amber-50/50 p-2 rounded-xl border border-amber-100/50 flex flex-col justify-center min-h-[40px]">
                                <span className="text-[7px] font-bold text-amber-700 uppercase tracking-wider mb-0.5">Υλικό / Φινίρισμα</span>
                                <span className="font-bold text-slate-700 text-[9px] leading-tight wrap-break-word">{displayPlating}</span>
                            </div>
                            <div className="bg-slate-50 p-2 rounded-xl border border-slate-100 flex flex-col justify-center min-h-[40px]">
                                <span className="text-[7px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">Βάρος</span>
                                <span className="font-bold text-slate-700 text-[10px]">{formatNumber(product.weight_g)}g</span>
                            </div>
                            
                            {/* Footer / QR Row */}
                            <div className="col-span-2 mt-1 flex items-center gap-3 bg-white rounded-xl border border-slate-100 p-1.5 pr-3 shadow-xs">
                                <div className="w-9 h-9 bg-slate-50 rounded-lg p-0.5 shrink-0 border border-slate-200 flex items-center justify-center">
                                    {qrDataUrl && <img src={qrDataUrl} className="w-full h-full object-contain mix-blend-multiply" />}
                                </div>
                                <div className="flex-1 flex flex-col justify-center">
                                    <span className="text-[10px] font-bold text-[#060b00] leading-tight wrap-break-word">{qrDescription}</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
              ) : (
                  <div className="flex w-full max-w-xs flex-col items-center gap-4 rounded-2xl border border-slate-200 bg-white p-8">
                      {qrDataUrl && <img src={qrDataUrl} alt={`QR ${displaySku}`} className="h-56 w-56 object-contain" />}
                      <div className="text-center">
                          <div className="font-mono text-2xl font-semibold text-slate-900">{displaySku}</div>
                          <div className="mt-1 text-sm text-slate-500">Σάρωση για λεπτομέρειες</div>
                      </div>
                  </div>
              )}
          </MobileSheet>
      )}

      {transferModal && (
          <MobileSheet
              title="Ενδοδιακίνηση"
              description={displaySku}
              icon={ArrowRightLeft}
              layer="z-160"
              onClose={() => closeStockModal(transferModal.reason, () => setTransferModal(null))}
              closeDisabled={stockMutationPending}
              bodyClassName="space-y-5 p-5"
              footer={(
                  <Button variant="primary" size="lg" className="w-full" onClick={handleTransferStock} disabled={stockMutationPending || !transferModal.reason.trim()}>
                      {stockMutationPending ? <><Spinner size={18} aria-hidden /> Επιβεβαίωση υπολοίπων...</> : 'Καταχώριση'}
                  </Button>
              )}
          >
              <div>
                  <div className={FIELD_LABEL}>Από</div>
                  <div className="text-base font-semibold text-slate-900">{warehouses.find(w => w.id === transferModal.sourceId)?.name}</div>
              </div>
              <label className="block">
                  <span className={FIELD_LABEL}>Προς</span>
                  <select value={transferModal.targetId} onChange={e => setTransferModal({...transferModal, targetId: e.target.value})} className={`${STOCK_INPUT} h-12`}>{warehouses.filter(w => w.id !== transferModal.sourceId).map(w => (<option key={w.id} value={w.id}>{w.name}</option>))}</select>
              </label>
              <div>
                  <div className={FIELD_LABEL}>Μέγεθος (προαιρετικό)</div>
                  <SizeChips options={stockSizeOptions(product, Object.keys(sizeCountsFor(transferModal.sourceId)))} counts={sizeCountsFor(transferModal.sourceId)} value={transferModal.sizeInfo} allowCustom={false} disabled={stockMutationPending} onChange={(sizeInfo) => setTransferModal({ ...transferModal, sizeInfo })} />
              </div>
              <div>
                  <div className={FIELD_LABEL}>Ποσότητα</div>
                  <QtyStepper min={1} value={transferModal.qty} disabled={stockMutationPending} onChange={(qty) => setTransferModal({ ...transferModal, qty })} />
              </div>
              <label className="block">
                  <span className={FIELD_LABEL}>Αιτιολογία (υποχρεωτική)</span>
                  <textarea value={transferModal.reason} onChange={e => setTransferModal({...transferModal, reason: e.target.value})} rows={2} className={STOCK_INPUT} placeholder="Αιτία της ενδοδιακίνησης"/>
              </label>
          </MobileSheet>
      )}

      {adjustModal && (
          <MobileSheet
              title="Διόρθωση Αποθέματος"
              description={<>{displaySku} · {warehouses.find(w => w.id === adjustModal.warehouseId)?.name}</>}
              layer="z-160"
              onClose={() => closeStockModal(adjustModal.reason, () => setAdjustModal(null))}
              closeDisabled={stockMutationPending}
              bodyClassName="space-y-5 p-5"
              footer={(
                  <Button variant={adjustModal.type === 'remove' ? 'danger' : 'primary'} size="lg" className="w-full" onClick={handleAdjustStock} disabled={stockMutationPending || !adjustModal.reason.trim()}>
                      {stockMutationPending ? <><Spinner size={18} aria-hidden /> Επιβεβαίωση υπολοίπου...</> : 'Καταχώριση'}
                  </Button>
              )}
          >
              {adjustModal.type !== 'set' && (
                  <SegmentedControl<'add' | 'remove'>
                      label="Είδος διόρθωσης"
                      className="flex w-full [&>button]:h-10! [&>button]:flex-1"
                      value={adjustModal.type}
                      options={[{ value: 'add', label: 'Προσθήκη (+)' }, { value: 'remove', label: 'Αφαίρεση (−)' }]}
                      onChange={(type) => setAdjustModal({ ...adjustModal, type })}
                  />
              )}
              <div>
                  <div className={FIELD_LABEL}>Μέγεθος (προαιρετικό)</div>
                  <SizeChips options={stockSizeOptions(product, Object.keys(sizeCountsFor(adjustModal.warehouseId)))} counts={sizeCountsFor(adjustModal.warehouseId)} value={adjustModal.sizeInfo} disabled={stockMutationPending} onChange={(sizeInfo) => setAdjustModal({ ...adjustModal, sizeInfo, qty: adjustModal.type === 'set' ? (sizeCountsFor(adjustModal.warehouseId)[sizeInfo] || 0) : adjustModal.qty })} />
              </div>
              <div>
                  <div className={FIELD_LABEL}>{adjustModal.type === 'set' ? 'Νέο φυσικό απόθεμα' : 'Ποσότητα'}</div>
                  <div className="flex items-center justify-between gap-3">
                      <QtyStepper label={adjustModal.type === 'set' ? 'Νέο φυσικό απόθεμα' : 'Ποσότητα'} min={adjustModal.type === 'set' ? 0 : 1} value={adjustModal.qty} disabled={stockMutationPending} onChange={(qty) => setAdjustModal({ ...adjustModal, qty })} />
                      <StockChange before={adjustBefore} after={adjustAfter} className="text-base" />
                  </div>
              </div>
              <label className="block">
                  <span className={FIELD_LABEL}>Αιτιολογία (υποχρεωτική)</span>
                  <textarea value={adjustModal.reason} onChange={e => setAdjustModal({...adjustModal, reason: e.target.value})} rows={2} className={STOCK_INPUT} placeholder="Αιτία της διόρθωσης"/>
              </label>
          </MobileSheet>
      )}
    </>
  );
}
