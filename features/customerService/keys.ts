export const customerServiceKeys = {
  all: ['customer-service'] as const,
  workspace: (store = false) => store ? ['customer-service', 'workspace', 'store'] as const : ['customer-service', 'workspace'] as const,
};
