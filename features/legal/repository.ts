import { withProtectedWrites } from '../../lib/appUpdates';
import { api } from '../../lib/supabase';
import {
  LegalCarrier,
  LegalSystemItem,
  LegalEnvironment,
  LegalDeliveryEvent,
  LegalDocument,
  LegalDocumentLine,
  LegalNumberingSequence,
  LegalNumberingAlignmentPreview,
  LegalNumberingAlignmentResult,
  LegalSettings,
  LegalTransmission,
  AadeCredentialSavePayload,
  AadeCredentialStatus,
  AadeRegistryCredentialSavePayload,
  AadeVatRegistryResult,
  PublicVatLookupResult,
  LegalRegistryConnectionStatus,
  LegalSyncParams,
  LegalSyncRun,
  ProformaDocument,
  ProformaDocumentLine,
  LegalExternalItemAlias,
  LegalOrderLinkMode,
  LegalOrderLineAllocation,
} from '../../types';

export const legalRepository = withProtectedWrites({
  getSettings: (): Promise<LegalSettings> => api.getLegalSettings(),
  saveSettings: (settings: LegalSettings): Promise<void> => api.saveLegalSettings(settings),
  saveSystemItems: (items: LegalSystemItem[]): Promise<LegalSystemItem[]> => api.saveLegalSystemItems(items),
  saveEnvironment: (environment: LegalEnvironment): Promise<void> => api.saveLegalEnvironment(environment),
  getCredentialStatus: (): Promise<AadeCredentialStatus> => api.getAadeCredentialStatus(),
  saveCredentials: (payload: AadeCredentialSavePayload): Promise<AadeCredentialStatus> => api.saveAadeCredentials(payload),
  saveRegistryCredentials: (payload: AadeRegistryCredentialSavePayload): Promise<AadeCredentialStatus> =>
    api.saveAadeRegistryCredentials(payload),
  testRegistryConnection: (requestedByVat: string): Promise<LegalRegistryConnectionStatus> =>
    api.testAadeRegistryConnection(requestedByVat),
  lookupVatRegistry: (payload: {
    vatNumber: string;
    requestedByVat?: string | null;
    referenceDate?: string | null;
  }): Promise<AadeVatRegistryResult> => api.lookupAadeVatRegistry(payload),
  lookupPublicVat: (vatNumber: string): Promise<PublicVatLookupResult | null> =>
    api.lookupAfm(vatNumber),
  getSequences: (): Promise<LegalNumberingSequence[]> => api.getLegalNumberingSequences(),
  saveSequence: (sequence: LegalNumberingSequence): Promise<void> => api.saveLegalNumberingSequence(sequence),
  previewNumberingAlignment: (): Promise<LegalNumberingAlignmentPreview> =>
    api.previewLegalNumberingAlignment(),
  applyNumberingAlignment: (expectedPreviewToken: string): Promise<LegalNumberingAlignmentResult> =>
    api.applyLegalNumberingAlignment(expectedPreviewToken),
  getCarriers: (): Promise<LegalCarrier[]> => api.getLegalCarriers(),
  saveCarrier: (carrier: LegalCarrier): Promise<void> => api.saveLegalCarrier(carrier),
  getDocumentLinks: (sinceDate: string) => api.getLegalDocumentLinks(sinceDate),
  getDocumentTotals: (): Promise<LegalDocument[]> => api.getLegalDocumentTotals(),
  getDocuments: (): Promise<LegalDocument[]> => api.getLegalDocuments(),
  getDocumentLines: (documentId: string): Promise<LegalDocumentLine[]> => api.getLegalDocumentLines(documentId),
  getAllDocumentLines: (): Promise<LegalDocumentLine[]> => api.getAllLegalDocumentLines(),
  getItemAliases: (): Promise<LegalExternalItemAlias[]> => api.getLegalExternalItemAliases(),
  saveItemAlias: (alias: LegalExternalItemAlias, userName?: string | null): Promise<void> =>
    api.saveLegalExternalItemAlias(alias, userName),
  deleteItemAlias: (alias: LegalExternalItemAlias, userName?: string | null): Promise<void> =>
    api.deleteLegalExternalItemAlias(alias, userName),
  linkArchiveCustomer: (
    source: 'legal' | 'proforma',
    documentId: string,
    customerId: string | null,
    userName?: string | null,
  ): Promise<void> => api.linkLegalArchiveCustomer(source, documentId, customerId, userName),
  linkArchiveOrder: (
    source: 'legal' | 'proforma',
    documentId: string,
    orderId: string | null,
    userName?: string | null,
    method?: 'automatic' | 'manual',
    linkMode?: LegalOrderLinkMode,
    allocations?: LegalOrderLineAllocation[],
  ): Promise<void> => api.linkLegalArchiveOrder(
    source,
    documentId,
    orderId,
    userName,
    method,
    linkMode,
    allocations,
  ),
  linkArchiveSeller: (
    documentId: string,
    sellerId: string | null,
    userName?: string | null,
    method?: 'automatic' | 'manual',
  ): Promise<void> => api.linkLegalArchiveSeller(documentId, sellerId, userName, method),
  linkArchiveDeliveryNote: (
    documentId: string,
    deliveryDocumentId: string | null,
    userName?: string | null,
  ): Promise<void> => api.linkLegalArchiveDeliveryNote(
    documentId,
    deliveryDocumentId,
    userName,
  ),
  enrichArchive: (): Promise<number> => api.enrichLegalArchiveDocuments(),
  getTransmissions: (documentId: string): Promise<LegalTransmission[]> => api.getLegalTransmissions(documentId),
  getDeliveryEvents: (documentId: string): Promise<LegalDeliveryEvent[]> => api.getLegalDeliveryEvents(documentId),
  getSyncRuns: (): Promise<LegalSyncRun[]> => api.getLegalSyncRuns(),
  clearSyncRuns: (): Promise<void> => api.clearLegalSyncRuns(),
  syncTransmittedDocuments: (params: LegalSyncParams): Promise<LegalSyncRun> => api.syncTransmittedLegalDocuments(params),
  getProformas: (): Promise<ProformaDocument[]> => api.getProformaDocuments(),
  getProformaLines: (proformaId: string): Promise<ProformaDocumentLine[]> => api.getProformaDocumentLines(proformaId),
  getAllProformaLines: (): Promise<ProformaDocumentLine[]> => api.getAllProformaDocumentLines(),
  saveProforma: (document: ProformaDocument, lines: ProformaDocumentLine[]): Promise<void> =>
    api.saveProformaDraft(document, lines),
  voidProforma: (documentId: string): Promise<void> => api.voidProformaDocument(documentId),
  deleteProforma: (documentId: string, userName?: string | null): Promise<void> =>
    api.deleteProformaDocument(documentId, userName),
  deleteDocument: (documentId: string, userName?: string | null): Promise<void> =>
    api.deleteLegalDocument(documentId, userName),
  markProformaConverted: (proformaId: string, legalDocumentId: string): Promise<void> =>
    api.markProformaConverted(proformaId, legalDocumentId),
  saveDraft: (document: LegalDocument, lines: LegalDocumentLine[]): Promise<void> => api.saveLegalDraft(document, lines),
  submitDocument: (documentId: string, userName?: string | null): Promise<LegalDocument> =>
    api.submitLegalDocument(documentId, userName),
  cancelDocument: (documentId: string, userName?: string | null): Promise<LegalDocument> =>
    api.cancelLegalDocument(documentId, userName),
  markPrinted: (documentId: string): Promise<void> => api.markLegalDocumentPrinted(documentId),
  registerTransfer: (documentId: string, userName?: string | null): Promise<void> =>
    api.registerLegalTransfer(documentId, userName),
  confirmDelivery: (documentId: string, userName?: string | null, failed = false): Promise<void> =>
    api.confirmLegalDelivery(documentId, userName, failed),
  pollDeliveryStatus: (documentId: string, userName?: string | null): Promise<void> =>
    api.pollLegalDeliveryStatus(documentId, userName),
  hasInspectionExitPin: (): Promise<boolean> => api.hasInspectionExitPin(),
  setInspectionExitPin: (pin: string): Promise<void> => api.setInspectionExitPin(pin),
});
