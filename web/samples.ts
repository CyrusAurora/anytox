import enSample from './samples/city-cycling.en.md';
import zhSample from './samples/city-cycling.zh.md';

export type SampleLang = 'zh' | 'en';

export interface Sample {
  name: string;
  text: string;
}

export const SAMPLES: Record<SampleLang, Sample> = {
  zh: { name: 'city-cycling.zh.md', text: zhSample },
  en: { name: 'city-cycling.en.md', text: enSample },
};
