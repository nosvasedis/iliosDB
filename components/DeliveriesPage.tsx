import { useOpenRequest } from '../features/navigation/openRequest';
import { formatNumber } from '../utils/numberFormat';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarRange, Plus } from 'lucide-react';
import DesktopPageHeader, { HeaderPrimaryButton } from './DesktopPageHeader';
import { useOrthodoxCalendarEvents } from '../hooks/api/useOrthodoxCalendarEvents';
import { useOrderDeliveryPlans } from '../hooks/api/useOrderDeliveryPlans';
import { useDeliveryAlerts } from '../hooks/useDeliveryAlerts';
import { api } from '../lib/supabase';
import { EnrichedDeliveryItem, Order, OrderDeliveryPlan, OrderDeliveryReminder, OrderShipment, OrderShipmentItem, OrderStatus } from '../types';
import { filterDeliveryItems, getDefaultDeliveryFilter, DeliveryFilterKey } from '../utils/deliveryFilters';
import { filterItemsForSelectedDay } from '../utils/deliveryWorklist';
import { getCalendarDayEvents } from '../utils/namedays';
import { useAuth } from './AuthContext';
import { useUI } from './UIProvider';
import DeliveryAgendaList from './deliveries/DeliveryAgendaList';
import UnplannedOrdersList from './deliveries/UnplannedOrdersList';
import { getUnplannedOrders } from '../features/orders/unplannedOrders';
import DeliveryAlertRail from './deliveries/DeliveryAlertRail';
import DeliveryCalendarGrid from './deliveries/DeliveryCalendarGrid';
import DeliveryDetailPanel from './deliveries/DeliveryDetailPanel';
import DeliveryFilters from './deliveries/DeliveryFilters';
import DeliveryPlannerModal from './deliveries/DeliveryPlannerModal';
import ShipmentCreationModal from './deliveries/ShipmentCreationModal';
import ShipmentUndoConfirmationModal from './deliveries/ShipmentUndoConfirmationModal';
import IliosLoader from './ui/IliosLoader';
import { invalidateAndRefetchAfterShipmentChange, invalidateOrdersAndBatches } from '../lib/queryInvalidation';

interface Props {
  pendingOrderId?: string | null;
  onConsumePendingOrderId?: () => void;
  onOpenOrder?: (order: Order) => void;
}

export default function DeliveriesPage({ pendingOrderId, onConsumePendingOrderId, onOpenOrder }: Props) {
  const queryClient = useQueryClient();
  const { showToast, confirm } = useUI();
  const { profile } = useAuth();
  const { plansQuery, remindersQuery, ordersQuery, customersQuery, batchesQuery, productsQuery, enrichedItems, isLoading } = useOrderDeliveryPlans();
  const [monthDate, setMonthDate] = useState(new Date());
  const orthodoxEventsQuery = useOrthodoxCalendarEvents(monthDate.getFullYear());
  const { attentionItems } = useDeliveryAlerts(enrichedItems);
  const [filter, setFilter] = useState<DeliveryFilterKey>('all');
  const [search, setSearch] = useState('');
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [dayScoped, setDayScoped] = useState(false);
  const [selectedItem, setSelectedItem] = useState<EnrichedDeliveryItem | null>(null);
  const [isPlannerOpen, setIsPlannerOpen] = useState(false);
  const [plannerOrder, setPlannerOrder] = useState<Order | null>(null);
  const [shipmentItem, setShipmentItem] = useState<EnrichedDeliveryItem | null>(null);
  const [shipmentUndoRequest, setShipmentUndoRequest] = useState<{ item: EnrichedDeliveryItem; shipment: OrderShipment; shipmentItems: OrderShipmentItem[] } | null>(null);
  const [isUndoingShipment, setIsUndoingShipment] = useState(false);
  const [loadingReminders, setLoadingReminders] = useState<Set<string>>(new Set());
  const defaultFilterApplied = useRef(false);

  useEffect(() => {
    if (defaultFilterApplied.current || isLoading) return;
    setFilter(getDefaultDeliveryFilter(enrichedItems));
    defaultFilterApplied.current = true;
  }, [enrichedItems, isLoading]);

  useEffect(() => {
    if (!pendingOrderId || !ordersQuery.data) return;
    const pendingOrder = ordersQuery.data.find((order) => order.id === pendingOrderId);
    if (pendingOrder) {
      setPlannerOrder(pendingOrder);
      setIsPlannerOpen(true);
      onConsumePendingOrderId?.();
    }
  }, [ordersQuery.data, onConsumePendingOrderId, pendingOrderId]);

  useOpenRequest('delivery', !isLoading, ({ orderId }) => {
    const item = enrichedItems.find((candidate) => candidate.order.id === orderId && candidate.plan.plan_status === 'active')
      || enrichedItems.find((candidate) => candidate.order.id === orderId);
    if (item) setSelectedItem(item);
  });

  // Keep selected item in sync with refreshed enriched data
  useEffect(() => {
    setSelectedItem((prev) => {
      if (!prev) return null;
      return enrichedItems.find((item) => item.plan.id === prev.plan.id) || null;
    });
  }, [enrichedItems]);

  const filteredItems = useMemo(
    () => filterDeliveryItems(enrichedItems, filter, search),
    [enrichedItems, filter, search]
  );

  const worklistItems = useMemo(() => {
    if (!dayScoped) return filteredItems;
    return filterItemsForSelectedDay(filteredItems, selectedDate);
  }, [dayScoped, filteredItems, selectedDate]);

  const selectedDateEvents = useMemo(
    () => getCalendarDayEvents(selectedDate, orthodoxEventsQuery.data || []),
    [orthodoxEventsQuery.data, selectedDate]
  );

  const plannerPlan = useMemo(() => {
    if (!plannerOrder) return null;
    return selectedItem?.order.id === plannerOrder.id
      ? selectedItem.plan
      : plansQuery.data?.find((plan) => plan.order_id === plannerOrder.id) || null;
  }, [plannerOrder, plansQuery.data, selectedItem]);

  const plannerReminders = useMemo(() => {
    if (!plannerPlan) return [];
    return remindersQuery.data?.filter((reminder) => reminder.plan_id === plannerPlan.id) || [];
  }, [plannerPlan, remindersQuery.data]);

  const unplannedOrders = useMemo(
    () => getUnplannedOrders(ordersQuery.data || [], plansQuery.data || [], batchesQuery.data || []),
    [ordersQuery.data, plansQuery.data, batchesQuery.data]
  );

  const planOrder = (order: Order) => {
    setSelectedItem(null);
    setPlannerOrder(order);
    setIsPlannerOpen(true);
  };

  const openNewPlan = () => {
    setPlannerOrder(null);
    setSelectedItem(null);
    setIsPlannerOpen(true);
  };

  const handleRefresh = () => {
    queryClient.invalidateQueries({ queryKey: ['order_delivery_plans'] });
    queryClient.invalidateQueries({ queryKey: ['order_delivery_reminders'] });
    void invalidateOrdersAndBatches(queryClient);
    queryClient.invalidateQueries({ queryKey: ['order_shipments'] });
    queryClient.invalidateQueries({ queryKey: ['orthodox_calendar_events'] });
  };

  const handleSavePlan = async (plan: OrderDeliveryPlan, reminders: OrderDeliveryReminder[]) => {
    if (plansQuery.data?.some((item) => item.id === plan.id)) {
      await api.updateOrderDeliveryPlan(plan, reminders);
      showToast('Το πλάνο παράδοσης ενημερώθηκε.', 'success');
    } else {
      await api.saveOrderDeliveryPlan(plan, reminders);
      showToast('Το πλάνο παράδοσης αποθηκεύτηκε.', 'success');
    }
    handleRefresh();
  };

  const handleReminderAction = async (reminder: OrderDeliveryReminder, action: 'complete' | 'snooze') => {
    setLoadingReminders((prev) => new Set(prev).add(reminder.id));
    try {
      if (action === 'complete') await api.completeDeliveryReminder(reminder.id);
      if (action === 'snooze') {
        await api.snoozeDeliveryReminder(reminder.id, new Date(Date.now() + 60 * 60 * 1000).toISOString());
      }
      handleRefresh();
    } finally {
      setLoadingReminders((prev) => {
        const next = new Set(prev);
        next.delete(reminder.id);
        return next;
      });
    }
  };

  const handleMarkDelivered = async (item: EnrichedDeliveryItem) => {
    const sr = item.shipment_readiness;
    if (sr && sr.total_batches > 0 && !sr.is_fully_ready) {
      const confirmed = await confirm({
        title: sr.ready_batches === 0 ? 'Δεν υπάρχει ετοιμότητα' : 'Μερική Ετοιμότητα',
        message: sr.ready_batches === 0
          ? `Κανένα τεμάχιο δεν είναι έτοιμο (0/${formatNumber(sr.total_qty)} τεμ. σε παραγωγή). Θέλετε σίγουρα να τη σημειώσετε ως παραδομένη;`
          : `Η παραγγελία δεν είναι πλήρως έτοιμη (${formatNumber(sr.ready_qty)}/${formatNumber(sr.total_qty)} τεμ. έτοιμα). Θέλετε σίγουρα να τη σημειώσετε ως παραδομένη;`,
        confirmText: 'Ναι, σήμανση ως παραδομένη',
        isDestructive: sr.ready_batches === 0,
      });
      if (!confirmed) return;
    }
    await api.completeOrderDeliveryPlan(item.plan.id, item.order.id);
    showToast('Η παράδοση σημειώθηκε ως ολοκληρωμένη.', 'success');
    handleRefresh();
  };

  const handleDeletePlan = async (item: EnrichedDeliveryItem) => {
    await api.deleteOrderDeliveryPlan(item.plan.id);
    showToast('Το πλάνο παράδοσης διαγράφηκε.', 'success');
    setSelectedItem(null);
    handleRefresh();
  };

  const handleShipReady = (item: EnrichedDeliveryItem) => {
    setShipmentItem(item);
  };

  const handleRevertShipment = async (shipment: OrderShipment, item: EnrichedDeliveryItem) => {
    try {
      const shipmentItems = await api.getOrderShipmentItems(shipment.id);
      setShipmentUndoRequest({ item, shipment, shipmentItems });
    } catch (e: any) {
      showToast(e?.message || 'Δεν φορτώθηκαν με ασφάλεια τα τεμάχια της αποστολής.', 'error');
    }
  };

  const handleConfirmShipmentUndo = async () => {
    if (!shipmentUndoRequest) return;
    const { shipment, item } = shipmentUndoRequest;
    setIsUndoingShipment(true);
    try {
      await api.revertPartialShipment({
        shipmentId: shipment.id,
        orderId: item.order.id,
        revertedBy: profile?.full_name || 'Σύστημα',
      });
      showToast(`Η αποστολή #${formatNumber(shipment.shipment_number)} αναιρέθηκε επιτυχώς.`, 'success');
      await invalidateAndRefetchAfterShipmentChange(queryClient, item.order.id);
      setShipmentUndoRequest(null);
      setSelectedItem(null);
    } catch (e: any) {
      showToast(e?.message || 'Σφάλμα κατά την αναίρεση αποστολής.', 'error');
    } finally {
      setIsUndoingShipment(false);
    }
  };

  const handleConfirmShipment = async (
    items: Array<{
      sku: string;
      variant_suffix?: string | null;
      size_info?: string | null;
      cord_color?: Order['items'][number]['cord_color'];
      enamel_color?: Order['items'][number]['enamel_color'];
      quantity: number;
      price_at_order: number;
      line_id?: string | null;
    }>,
    notes: string | null
  ) => {
    if (!shipmentItem) return;
    const order = shipmentItem.order;
    try {
      await api.createPartialShipment({
        orderId: order.id,
        orderItems: order.items.map((i) => ({
          sku: i.sku,
          variant_suffix: i.variant_suffix,
          quantity: i.quantity,
          price_at_order: i.price_at_order,
          size_info: i.size_info,
          cord_color: i.cord_color,
          enamel_color: i.enamel_color,
          line_id: i.line_id || null,
        })),
        items: items.map((i) => ({
          sku: i.sku,
          variant_suffix: i.variant_suffix,
          size_info: i.size_info,
          cord_color: i.cord_color,
          enamel_color: i.enamel_color,
          quantity: i.quantity,
          price_at_order: i.price_at_order,
          line_id: i.line_id || null,
        })),
        shippedBy: profile?.full_name || 'Σύστημα',
        deliveryPlanId: shipmentItem.plan.id,
        notes,
        allBatches: batchesQuery.data || [],
      });
      await invalidateAndRefetchAfterShipmentChange(queryClient, order.id);
      setSelectedItem(null);
      handleRefresh();
    } catch (e: any) {
      showToast(e?.message || 'Σφάλμα κατά την αποστολή.', 'error');
      throw e;
    }
  };

  const handleSelectDate = (date: Date) => {
    setSelectedDate(date);
    setDayScoped(true);
    // Η στήλη δείχνει τη λίστα της ημέρας· αν πατήθηκε παράδοση, επιλέγεται αμέσως μετά.
    setSelectedItem(null);
    setMonthDate(new Date(date.getFullYear(), date.getMonth(), 1));
  };

  const alertRail = (
    <DeliveryAlertRail
      stacked
      attentionItems={attentionItems}
      onSelectItem={(entry) => {
        setSelectedItem(entry.item);
        setDayScoped(false);
      }}
      onCompleteReminder={(reminder) => handleReminderAction(reminder, 'complete')}
      onSnoozeReminder={(reminder) => handleReminderAction(reminder, 'snooze')}
      onShowAll={() => {
        setFilter('attention');
        setDayScoped(false);
      }}
      loadingReminders={loadingReminders}
    />
  );

  // Στη στενή οθόνη οι λεπτομέρειες είναι κάτω από τον μήνα: φέρνουμε στην οθόνη ό,τι μόλις άνοιξε.
  const sideRef = useRef<HTMLElement>(null);
  const selectedPlanId = selectedItem?.plan.id;
  useEffect(() => {
    const side = sideRef.current;
    if (!selectedPlanId || !side) return;
    if (side.getBoundingClientRect().top > window.innerHeight - 200) side.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [selectedPlanId]);

  return (
    <div className="space-y-4">
      <DesktopPageHeader
        icon={CalendarRange}
        title="Ημερολόγιο"
        subtitle="Παραδόσεις, κλήσεις και αποστολές"
        tail={(
          <HeaderPrimaryButton icon={Plus} onClick={openNewPlan}>
            Νέο πλάνο
          </HeaderPrimaryButton>
        )}
      />

      <DeliveryFilters
        filter={filter}
        search={search}
        onFilterChange={(next) => {
          setFilter(next);
          setDayScoped(false);
        }}
        onSearchChange={setSearch}
      />

      {isLoading ? (
        <IliosLoader variant="section" detail="Παραδόσεις" />
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 min-[1180px]:grid-cols-[minmax(0,1fr)_320px] min-[1500px]:grid-cols-[minmax(0,1fr)_380px]">
          <DeliveryCalendarGrid
            monthDate={monthDate}
            onMonthChange={setMonthDate}
            items={filteredItems}
            majorEvents={orthodoxEventsQuery.data || []}
            selectedDate={selectedDate}
            selectedItem={selectedItem}
            onSelectDate={handleSelectDate}
            onSelectItem={setSelectedItem}
            defaultCollapsed={false}
          />

          <aside ref={sideRef} aria-label="Παραδόσεις" className="scroll-mt-4 rounded-2xl border border-slate-200 bg-white p-4 min-[1180px]:sticky min-[1180px]:top-4 min-[1180px]:max-h-[calc(100dvh-2rem)] min-[1180px]:overflow-y-auto">
            {selectedItem ? (
              <DeliveryDetailPanel
                item={selectedItem}
                onClose={() => setSelectedItem(null)}
                onEditPlan={(item) => {
                  setPlannerOrder(item.order);
                  setSelectedItem(item);
                  setIsPlannerOpen(true);
                }}
                onOpenOrder={(item) => onOpenOrder?.(item.order)}
                onMarkDelivered={handleMarkDelivered}
                onDeletePlan={handleDeletePlan}
                onCompleteReminder={(reminder) => handleReminderAction(reminder, 'complete')}
                onSnoozeReminder={(reminder) => handleReminderAction(reminder, 'snooze')}
                onShipReady={handleShipReady}
                onRevertShipment={handleRevertShipment}
                loadingReminders={loadingReminders}
              />
            ) : (
              <div className="space-y-4 divide-y divide-slate-200 [&>*+*]:pt-3">
                {/* Με επιλεγμένη ημέρα προηγείται η λίστα της. */}
                {!dayScoped && attentionItems.length > 0 && alertRail}
                <DeliveryAgendaList
                  framed={false}
                  items={worklistItems}
                  selectedDate={selectedDate}
                  dayScoped={dayScoped}
                  dayEvents={dayScoped ? selectedDateEvents : []}
                  onSelectItem={setSelectedItem}
                  onClearDayScope={() => setDayScoped(false)}
                  onShowAll={() => {
                    setFilter('all');
                    setDayScoped(false);
                  }}
                  onShowToday={() => {
                    setFilter('today');
                    setSelectedDate(new Date());
                    setDayScoped(true);
                  }}
                  onCompleteReminder={(reminder) => handleReminderAction(reminder, 'complete')}
                  loadingReminders={loadingReminders}
                  grouped={filter === 'today' || filter === 'attention' || filter === 'overdue' || !dayScoped}
                />
                {dayScoped && attentionItems.length > 0 && alertRail}
                {!dayScoped && !search && filter !== 'completed' && unplannedOrders.length > 0 && (
                  <UnplannedOrdersList entries={unplannedOrders} onPlan={planOrder} />
                )}
              </div>
            )}
          </aside>
        </div>
      )}

      <DeliveryPlannerModal
        isOpen={isPlannerOpen}
        onClose={() => setIsPlannerOpen(false)}
        onSave={handleSavePlan}
        orders={(ordersQuery.data || []).filter((o) => o.status !== OrderStatus.Delivered)}
        customers={customersQuery.data || []}
        selectedOrder={plannerOrder}
        existingPlan={plannerPlan}
        existingReminders={plannerReminders}
      />

      {shipmentItem && (
        <ShipmentCreationModal
          order={shipmentItem.order}
          batches={batchesQuery.data || []}
          products={productsQuery.data || []}
          deliveryPlanId={shipmentItem.plan.id}
          userName={profile?.full_name || 'Σύστημα'}
          onConfirm={handleConfirmShipment}
          onClose={() => setShipmentItem(null)}
        />
      )}

      {shipmentUndoRequest && (
        <ShipmentUndoConfirmationModal
          order={shipmentUndoRequest.item.order}
          shipment={shipmentUndoRequest.shipment}
          shipmentItems={shipmentUndoRequest.shipmentItems}
          isSubmitting={isUndoingShipment}
          onCancel={() => {
            if (!isUndoingShipment) setShipmentUndoRequest(null);
          }}
          onConfirm={handleConfirmShipmentUndo}
        />
      )}
    </div>
  );
}
