export interface TextBubble {
  id: string;
  originalText: string;
  translatedText: string;
  x: number; // 0-1 percentage
  y: number; // 0-1 percentage
  width: number; // 0-1 percentage
  height: number; // 0-1 percentage
}

export interface PageResult {
  pageNumber: number;
  bubbles: TextBubble[];
}

export interface TranslationResult {
  pages: PageResult[];
  authorNote?: string;
}

export type AppState = 'IDLE' | 'UPLOADING' | 'PROCESSING' | 'VIEWING' | 'ERROR' | 'PDF_PAGES';

export type Vendor = 'google' | 'openai' | 'anthropic' | 'deepseek' | 'device';

export type ModelType = 
  | 'gemini-3-flash-preview' 
  | 'gemini-flash-latest' 
  | 'gemini-3.1-pro-preview'
  | 'gpt-4o'
  | 'gpt-4o-mini'
  | 'claude-3-5-sonnet-latest'
  | 'local-compute-ocr';

export interface ModelInfo {
  id: ModelType;
  vendor: Vendor;
  name: string;
  desc: string;
}

export interface HistoryItem {
  id: string;
  name: string;
  timestamp: number;
  result: TranslationResult;
  model: ModelType;
  thumbnail?: string; 
  originalImage?: string;
}
