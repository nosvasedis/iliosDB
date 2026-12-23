export const repairKeys = {
  all: ['repairs'] as const,
  workspace: (store = false) => store ? ['repairs', 'workspace', 'store'] as const : ['repairs', 'workspace'] as const,
};
