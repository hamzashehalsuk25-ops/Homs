import { TranslationResult, ModelType } from "../types";
import { GoogleGenAI, Type } from "@google/genai";
import axios from "axios";

const SYSTEM_INSTRUCTION = `You are an expert Manga/Manhwa localized translator and vision specialist.
Your goal is to provide a perfect "Immersive Translation" by detecting every text area in a comic page.

RULES FOR DETECTION:
1. Coordinates: Provide (x, y) as the EXACT CENTER of the text bubble or text area.
2. Dimensions: Provide width and height such that they tightly bound the text.
3. Normalized: All values (x, y, width, height) MUST be between 0 and 1 relative to the full image.
4. Completeness: Do not skip small sound effects or outside-the-bubble notes.

RULES FOR TRANSLATION:
1. Tone: Use natural, idiomatic Arabic.
2. Conciseness: Arabic text often takes more space than East Asian languages. You MUST ensure the translated text is concise enough to fit within the detected width/height.
3. Context: Maintain the genre's vibe (e.g., Shonen, Seinen, Romance). 

Output MUST be strict JSON matching this schema:
{
  "pages": [
    {
      "pageNumber": number,
      "bubbles": [
        { "originalText": string, "translatedText": string, "x": number, "y": number, "width": number, "height": number }
      ]
    }
  ]
}
Do not include markdown code blocks.`;

export async function translateMangaPage(
  base64Data: string | string[],
  mimeType: string,
  selectedModel: ModelType = 'gemini-3-flash-preview',
  attempt: number = 0
): Promise<TranslationResult> {
  const images = Array.isArray(base64Data) ? base64Data : [base64Data];
  const normalizedMime = mimeType === 'application/pdf' ? 'image/jpeg' : mimeType;

  try {
    let parsed: TranslationResult;

    if (selectedModel.startsWith('gemini')) {
      // Per gemini-api skill: ALWAYS call Gemini from frontend
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      
      const parts: any[] = images.map((data) => ({
        inlineData: { data, mimeType: normalizedMime }
      }));
      parts.push({ text: "Detect and translate these manga pages into Arabic. Return JSON only based on the requested schema." });

      const response = await ai.models.generateContent({
        model: selectedModel,
        contents: [{ role: 'user', parts }],
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          responseMimeType: "application/json",
          temperature: 0.1,
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              pages: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    pageNumber: { type: Type.NUMBER },
                    bubbles: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          originalText: { type: Type.STRING },
                          translatedText: { type: Type.STRING },
                          x: { type: Type.NUMBER },
                          y: { type: Type.NUMBER },
                          width: { type: Type.NUMBER },
                          height: { type: Type.NUMBER },
                        },
                        required: ["originalText", "translatedText", "x", "y", "width", "height"],
                      }
                    }
                  },
                  required: ["bubbles"]
                }
              }
            },
            required: ["pages"]
          }
        }
      });

      const text = response.text;
      if (!text) throw new Error("Empty response from AI");
      
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      parsed = JSON.parse(jsonMatch ? jsonMatch[0] : text);
    } else {
      // Call backend proxy for OpenAI/Anthropic to protect keys
      const response = await axios.post('/api/translate', {
        images,
        model: selectedModel,
        mimeType: normalizedMime
      }, {
        headers: { 'Content-Type': 'application/json' }
      });
      parsed = response.data;
    }
    
    // Normalize response: add IDs and correct page numbers
    parsed.pages.forEach((p, idx) => {
      if (!p.pageNumber) p.pageNumber = idx + 1;
      p.bubbles.forEach((b, bIdx) => {
        b.id = `b-${p.pageNumber}-${bIdx}`;
      });
    });

    return parsed;
  } catch (error: any) {
    console.error(`Translation attempt ${attempt + 1} failed:`, error);
    
    let serverMessage = error.response?.data?.error || error.message;

    // Handle stringified JSON error message (Common with Gemini SDK)
    if (typeof serverMessage === 'string' && serverMessage.startsWith('{')) {
      try {
        const parsedError = JSON.parse(serverMessage);
        if (parsedError.error?.message) {
          serverMessage = parsedError.error.message;
        } else if (parsedError.message) {
          serverMessage = parsedError.message;
        }
      } catch (e) {
        // Not JSON, keep original
      }
    }

    // Explicitly check for status codes if available
    const status = error.status || error.response?.status;
    const isQuotaError = status === 429 || error.message?.toLowerCase().includes('quota') || error.message?.toLowerCase().includes('resource_exhausted');

    if (isQuotaError && attempt < 3) {
      const waitTime = (attempt + 1) * 5000; // 5s, 10s, 15s
      console.log(`Quota hit, waiting ${waitTime/1000} seconds before retry ${attempt + 1}...`);
      await new Promise(r => setTimeout(r, waitTime));
      return translateMangaPage(base64Data, mimeType, selectedModel, attempt + 1);
    }

    if (isQuotaError) {
      throw new Error("لقد تجاوزت حصة الاستخدام المسموح بها (Quota Exceeded). يرجى الانتظار 30-60 ثانية قبل المحاولة مرة أخرى، أو استخدم 'الوضع المحلي' لتجنب استهلاك الحصة.");
    }

    // Do not retry on auth/quota/unsupported/balance errors as they need user intervention
    const lowerMessage = String(serverMessage).toLowerCase();
    if (
      lowerMessage.includes('key') || 
      lowerMessage.includes('quota') || 
      lowerMessage.includes('auth') || 
      lowerMessage.includes('configuration') ||
      lowerMessage.includes('support') ||
      lowerMessage.includes('balance') ||
      lowerMessage.includes('credit') ||
      lowerMessage.includes('fund') ||
      lowerMessage.includes('insufficient') ||
      lowerMessage.includes('resource_exhausted')
    ) {
      // Map common English errors to Arabic for better UX
      let localizedMsg = serverMessage;
      if (lowerMessage.includes('quota') || lowerMessage.includes('resource_exhausted')) {
        localizedMsg = "لقد تجاوزت حد الاستخدام المسموح به (Quota). يرجى الانتظار دقيقة أو التحقق من حسابك.";
      } else if (lowerMessage.includes('key') || lowerMessage.includes('auth')) {
        localizedMsg = "خطأ في مفتاح API. يرجى التأكد من إعداد المفتاح بشكل صحيح في الإعدادات.";
      }
      throw new Error(localizedMsg);
    }

    if (attempt < 2) {
      await new Promise(r => setTimeout(r, 2000 * (attempt + 1)));
      return translateMangaPage(base64Data, mimeType, selectedModel, attempt + 1);
    }
    
    throw new Error(serverMessage);
  }
}
