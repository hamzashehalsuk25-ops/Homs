import { pipeline } from '@xenova/transformers';

let translator: any = null;
let currentModel: string = '';

export async function translateTextLocal(
  text: string, 
  onProgress?: (progress: number) => void
) {
  try {
    const modelName = 'Xenova/opus-mt-en-ar'; 
    
    if (!translator || currentModel !== modelName) {
      translator = await pipeline('translation', modelName, {
        progress_callback: (p: any) => {
          if (p.status === 'progress' && onProgress) {
            onProgress(p.progress);
          }
        }
      });
      currentModel = modelName;
    }

    const output = await translator(text);
    return output[0].translation_text;
  } catch (error) {
    console.error('Local translation failed:', error);
    return text; // Return original on failure
  }
}

// Progress bit
export let downloadProgress = 0;

export async function preloadModel(onProgress?: (progress: number) => void) {
  const modelName = 'Xenova/opus-mt-en-ar';
  try {
    if (!translator || currentModel !== modelName) {
      translator = await pipeline('translation', modelName, {
        progress_callback: (p: any) => {
          if (p.status === 'progress' && onProgress) {
            onProgress(p.progress || 0);
          }
        }
      });
      currentModel = modelName;
    }
    return true;
  } catch (error) {
    console.error('Model preload failed:', error);
    return false;
  }
}
