const EN = {
  view: 'View',
  page: 'Page',
  deck: 'Deck',
  theme: 'Theme',
  shuffle: 'Shuffle',
  light: 'Light',
  dark: 'Dark',
  auto: 'Auto',
  edit: 'Edit',
  done: 'Done',
  save: 'Save',
  saved: 'Saved',
  export: 'Export',
  markdown: 'Markdown',
  json: 'JSON',
  print: 'Print',
  makeYourOwn: 'Make your own',
  undo: 'Undo',
  redo: 'Redo',
  moveUp: 'Move up',
  moveDown: 'Move down',
  layout: 'Layout',
  delete: 'Delete',
  deleted: 'Deleted',
  unsavedChanges: 'Unsaved changes',
  slide: 'Slide',
  notes: 'Notes',
  close: 'Close',
  toolbar: 'Document toolbar',
} as const;

export type TranslationKey = keyof typeof EN;

const ZH: Record<TranslationKey, string> = {
  view: '视图',
  page: '页面',
  deck: '演示',
  theme: '主题',
  shuffle: '随机',
  light: '浅色',
  dark: '深色',
  auto: '自动',
  edit: '编辑',
  done: '完成',
  save: '保存',
  saved: '已保存',
  export: '导出',
  markdown: 'Markdown',
  json: 'JSON',
  print: '打印',
  makeYourOwn: '制作自己的',
  undo: '撤销',
  redo: '重做',
  moveUp: '上移',
  moveDown: '下移',
  layout: '布局',
  delete: '删除',
  deleted: '已删除',
  unsavedChanges: '有未保存的更改',
  slide: '幻灯片',
  notes: '备注',
  close: '关闭',
  toolbar: '文档工具栏',
};

export function t(key: TranslationKey, lang?: string): string {
  if (lang !== undefined && lang.toLowerCase().startsWith('zh')) {
    return ZH[key];
  }
  return EN[key];
}
