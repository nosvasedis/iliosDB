export const consignmentKeys = {
  all: ['consignments'] as const,
  workspace: (store = false) => store ? ['consignments', 'workspace', 'store'] as const : ['consignments', 'workspace'] as const,
};
