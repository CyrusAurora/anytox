export type Lang = 'zh' | 'en';

export interface Strings {
  language: string;
  repo: string;
  drop: string;
  dropHint: string;
  pasteLabel: string;
  pastePlaceholder: string;
  convert: string;
  trySample: string;
  sampleZh: string;
  sampleEn: string;
  theme: string;
  paper: string;
  ink: string;
  studio: string;
  sage: string;
  mono: string;
  dusk: string;
  view: string;
  page: string;
  deck: string;
  download: string;
  openTab: string;
  copyMd: string;
  preview: string;
  reading: string;
  converting: string;
  copied: string;
  copyFailed: string;
  emptyInput: string;
  noTextLayer: string;
  unsupported: string;
  failed: string;
  aiTitle: string;
  aiProvider: string;
  aiChooseProvider: string;
  aiOtherProvider: string;
  aiModel: string;
  aiModelPlaceholder: string;
  aiBaseUrl: string;
  aiApiKey: string;
  aiShowKey: string;
  aiHideKey: string;
  aiRemember: string;
  aiHelper: string;
  aiArrange: string;
  aiArranging: string;
  aiCancel: string;
  aiMissing: string;
  aiKeyRejected: string;
  aiProviderBusy: string;
  aiUnreachable: string;
  aiKeptStructure: string;
  aiFailed: string;
}

const EN: Strings = {
  language: 'Language',
  repo: 'GitHub repository',
  drop: 'Drop a file here, or click to choose',
  dropHint: 'Markdown, CSV, text, PDF, HTML',
  pasteLabel: 'or paste text',
  pastePlaceholder: 'Paste Markdown, CSV or plain text here',
  convert: 'Convert',
  trySample: 'Try a sample',
  sampleZh: '中文示例',
  sampleEn: 'English sample',
  theme: 'Theme',
  paper: 'Paper',
  ink: 'Ink',
  studio: 'Studio',
  sage: 'Sage',
  mono: 'Mono',
  dusk: 'Dusk',
  view: 'View',
  page: 'Page',
  deck: 'Deck',
  download: 'Download .html',
  openTab: 'Open in new tab',
  copyMd: 'Copy Markdown',
  preview: 'Preview',
  reading: 'Reading file…',
  converting: 'Converting…',
  copied: 'Markdown copied.',
  copyFailed: 'Could not copy. Select the text and copy it manually.',
  emptyInput: 'Paste some text or choose a file.',
  noTextLayer: 'This PDF has no text layer.',
  unsupported: 'This file type is not supported.',
  failed: 'Could not convert this file.',
  aiTitle: 'Arrange with AI (optional)',
  aiProvider: 'Provider',
  aiChooseProvider: 'Choose a provider',
  aiOtherProvider: 'Other OpenAI-compatible',
  aiModel: 'Model',
  aiModelPlaceholder: 'e.g. a :free model id',
  aiBaseUrl: 'Base URL',
  aiApiKey: 'API key',
  aiShowKey: 'Show',
  aiHideKey: 'Hide',
  aiRemember: 'Remember on this device',
  aiHelper: 'Your key and text go straight from this browser to the provider you choose.',
  aiArrange: 'Arrange',
  aiArranging: 'Arranging…',
  aiCancel: 'Cancel',
  aiMissing: 'Choose a provider, then enter a model and an API key. Other services also need a base URL.',
  aiKeyRejected: 'The key was rejected.',
  aiProviderBusy: 'The provider is busy. Try again in a minute.',
  aiUnreachable: "This provider can't be reached from the browser. Use the command line instead.",
  aiKeptStructure: 'Kept the original structure.',
  aiFailed: 'The provider could not arrange this text.',
};

const ZH: Strings = {
  language: '语言',
  repo: 'GitHub 仓库',
  drop: '拖入文件，或点击选择',
  dropHint: 'Markdown、CSV、文本、PDF、HTML',
  pasteLabel: '或粘贴文本',
  pastePlaceholder: '在这里粘贴 Markdown、CSV 或纯文本',
  convert: '转换',
  trySample: '试试示例',
  sampleZh: '中文示例',
  sampleEn: '英文示例',
  theme: '主题',
  paper: 'Paper',
  ink: 'Ink',
  studio: 'Studio',
  sage: 'Sage',
  mono: 'Mono',
  dusk: 'Dusk',
  view: '视图',
  page: '页面',
  deck: '演示',
  download: '下载 .html',
  openTab: '在新标签页打开',
  copyMd: '复制 Markdown',
  preview: '预览',
  reading: '正在读取文件…',
  converting: '正在转换…',
  copied: '已复制 Markdown。',
  copyFailed: '无法复制，请手动选择文本。',
  emptyInput: '请粘贴文本或选择文件。',
  noTextLayer: '这个 PDF 没有文字层。',
  unsupported: '不支持这种文件类型。',
  failed: '无法转换这个文件。',
  aiTitle: '用 AI 整理结构（可选）',
  aiProvider: '服务商',
  aiChooseProvider: '选择服务商',
  aiOtherProvider: '其他 OpenAI 兼容',
  aiModel: '模型',
  aiModelPlaceholder: 'e.g. a :free model id',
  aiBaseUrl: '基础 URL',
  aiApiKey: 'API 密钥',
  aiShowKey: '显示',
  aiHideKey: '隐藏',
  aiRemember: '在此设备上记住',
  aiHelper: '密钥和文本只会从这个浏览器直接发给你选的服务商。',
  aiArrange: '整理',
  aiArranging: '正在整理…',
  aiCancel: '取消',
  aiMissing: '请先选择服务商，再填写模型和 API 密钥；其他服务还需要基础 URL。',
  aiKeyRejected: '密钥被拒绝。',
  aiProviderBusy: '服务商繁忙，请一分钟后再试。',
  aiUnreachable: '无法从这个浏览器访问该服务商，请改用命令行。',
  aiKeptStructure: '保留了原始结构。',
  aiFailed: '服务商无法整理这段文本。',
};

export const STRINGS: Record<Lang, Strings> = { en: EN, zh: ZH };

export function detectLang(value: string | undefined): Lang {
  return value !== undefined && value.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}
