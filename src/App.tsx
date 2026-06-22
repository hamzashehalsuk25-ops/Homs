/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { 
  Upload, 
  Image as ImageIcon, 
  Languages, 
  Settings, 
  ArrowRight, 
  Loader2, 
  CheckCircle2, 
  AlertCircle,
  Eye,
  EyeOff,
  Type,
  Maximize2,
  Minimize2,
  Trash2,
  History,
  ChevronRight,
  ChevronLeft,
  FileText,
  Download,
  WifiOff,
  Sparkles,
  Zap,
  X
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { translateMangaPage } from './services/gemini';
import { translateTextLocal, preloadModel } from './services/localTranslation';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './lib/db';
import { AppState, TextBubble, TranslationResult, PageResult, ModelType, ModelInfo, Vendor, HistoryItem } from './types';
import * as pdfjs from 'pdfjs-dist';
import { jsPDF } from 'jspdf';

// Set up PDF.js worker
pdfjs.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

// --- Components ---

const MODELS: ModelInfo[] = [
  { id: 'local-compute-ocr', vendor: 'device', name: 'الترجمة المحلية (English → Arabic)', desc: 'تحليل الصور وترجمة النصوص الإنجليزية باستخدام موارد جهازك فقط (للمتصفحات الحديثة)' },
  { id: 'gemini-3-flash-preview', vendor: 'google', name: 'Gemini 3 Flash (Alpha)', desc: 'الأسرع والأحدث - موصى به للمانجا' },
  { id: 'gemini-flash-latest', vendor: 'google', name: 'Gemini Flash Stable', desc: 'أداء مستقر وموثوق' },
  { id: 'gemini-3.1-pro-preview', vendor: 'google', name: 'Gemini 3.1 Pro', desc: 'أعلى دقة في الترجمة والفهم' },
];

const ModelSelector = ({ selectedModel, setSelectedModel }: { selectedModel: ModelType, setSelectedModel: (m: ModelType) => void }) => {
  const vendors: Vendor[] = ['device', 'google'];
  
  return (
    <div className="space-y-4">
      {vendors.map(vendor => (
        <div key={vendor} className="space-y-2">
          <h4 className="text-[9px] font-black uppercase tracking-widest text-slate-500 pl-1 border-r-2 border-slate-800 pr-2">
            {vendor === 'device' ? 'Local Compute' : 'Google DeepMind'}
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {MODELS.filter(m => m.vendor === vendor).map((m) => (
              <button
                key={m.id}
                id={`model-selector-${m.id}`}
                onClick={() => setSelectedModel(m.id)}
                className={`text-right p-3 rounded-xl border transition-all ${
                  selectedModel === m.id 
                  ? 'bg-indigo-600/20 border-indigo-500 shadow-[0_0_15px_rgba(99,102,241,0.2)]' 
                  : 'bg-slate-800/50 border-slate-700/50 hover:border-slate-600'
                }`}
              >
                <div className="flex justify-between items-center mb-1">
                  <span className={`text-[10px] font-black uppercase tracking-widest ${selectedModel === m.id ? 'text-indigo-400' : 'text-slate-500'}`}>
                    {selectedModel === m.id ? 'Active' : vendor === 'device' ? 'WASM' : 'Standby'}
                  </span>
                  <div className={`w-2 h-2 rounded-full ${selectedModel === m.id ? 'bg-indigo-500 animate-pulse' : 'bg-slate-700'}`} />
                </div>
                <p className="text-xs font-bold text-white leading-tight">{m.name}</p>
                <p className="text-[9px] text-slate-500 mt-1">{m.desc}</p>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
};

const Header = ({ isOnline }: { isOnline: boolean }) => (
  <header className="h-16 border-b border-slate-800 bg-slate-900/50 backdrop-blur-xl sticky top-0 z-50 flex items-center shrink-0">
    <div className="max-w-7xl mx-auto w-full px-8 flex items-center justify-between">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 bg-indigo-600 rounded-xl flex items-center justify-center shadow-lg shadow-indigo-500/20">
          <Languages className="text-white w-6 h-6" />
        </div>
        <div>
          <h1 className="text-xl font-bold tracking-tight text-white">مانجا أوفرسيت</h1>
          <p className="text-[10px] text-slate-400 uppercase tracking-widest leading-none mt-1">Manga Overset - AI Lens Engine</p>
        </div>
      </div>
      <nav className="flex items-center gap-6">
        <div className={`hidden md:flex items-center gap-2 px-4 py-1.5 rounded-full border ${isOnline ? 'bg-slate-800/50 border-slate-700' : 'bg-red-500/10 border-red-500/20'}`}>
          <span className={`w-2 h-2 rounded-full ${isOnline ? 'bg-green-500 animate-pulse' : 'bg-red-500'}`}></span>
          <span className={`text-[10px] font-bold uppercase tracking-wider ${isOnline ? 'text-slate-300' : 'text-red-500'}`}>
            {isOnline ? 'Mobile + Cloud Proxy' : 'Local Device Only'}
          </span>
        </div>
      </nav>
    </div>
  </header>
);

const App = () => {
  const [state, setState] = useState<AppState>('IDLE');
  const [image, setImage] = useState<{ url: string; base64: string; type: string } | null>(null);
  const [pdfPages, setPdfPages] = useState<string[]>([]);
  const [totalPdfPages, setTotalPdfPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(0);
  const [result, setResult] = useState<TranslationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [quotaWarning, setQuotaWarning] = useState(false);
  const [modelProgress, setModelProgress] = useState(0);
  const [showOriginal, setShowOriginal] = useState(false);
  const [fontSize, setFontSize] = useState(12);
  const [opacity, setOpacity] = useState(0.85); // Matches theme default
  const [selectedModel, setSelectedModel] = useState<ModelType>('gemini-3-flash-preview');
  const [ocrQuality, setOcrQuality] = useState<'fast' | 'accurate'>('accurate');
  const [keepAwake, setKeepAwake] = useState(true);
  const [showSidebar, setShowSidebar] = useState(true);
  const [isPreloading, setIsPreloading] = useState(false);
  const [preloadProgress, setPreloadProgress] = useState(0);
  const [modelReady, setModelReady] = useState(false);
  const [editingBubbleId, setEditingBubbleId] = useState<string | null>(null);
  const [currentHistoryId, setCurrentHistoryId] = useState<string | null>(null);
  const history = useLiveQuery(() => db.history.orderBy('timestamp').reverse().toArray()) || [];

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const wakeLockRef = useRef<any>(null);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Screen Wake Lock Logic
  useEffect(() => {
    const requestWakeLock = async () => {
      if ('wakeLock' in navigator && state === 'PROCESSING' && keepAwake) {
        try {
          // Wake lock is only allowed when page is visible
          if (document.visibilityState === 'visible') {
            wakeLockRef.current = await (navigator as any).wakeLock.request('screen');
            console.log('Screen Wake Lock is active');
          }
        } catch (err: any) {
          if (err.name === 'NotAllowedError') {
            console.warn('Wake Lock is disallowed by permissions policy or user settings.');
          } else {
            console.error('Wake Lock Error:', err);
          }
        }
      }
    };

    const releaseWakeLock = async () => {
      if (wakeLockRef.current) {
        await wakeLockRef.current.release();
        wakeLockRef.current = null;
        console.log('Screen Wake Lock released');
      }
    };

    if (state === 'PROCESSING' && keepAwake) {
      requestWakeLock();
      
      const handleVisibilityChange = async () => {
        if (wakeLockRef.current !== null && document.visibilityState === 'visible') {
          requestWakeLock();
        }
      };
      
      document.addEventListener('visibilitychange', handleVisibilityChange);
      return () => {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        releaseWakeLock();
      };
    } else {
      releaseWakeLock();
    }
  }, [state, keepAwake]);

  const saveToHistory = async (name: string, result: TranslationResult, model: ModelType, originalImage?: string) => {
    const id = crypto.randomUUID();
    const newItem: HistoryItem = {
      id,
      name,
      timestamp: Date.now(),
      result,
      model,
      originalImage // Store full image in IndexedDB
    };
    
    await db.history.add(newItem);
    setCurrentHistoryId(id);
    // Keep only last 50 items to save space
    const count = await db.history.count();
    if (count > 50) {
      const oldest = await db.history.orderBy('timestamp').first();
      if (oldest?.id) await db.history.delete(oldest.id);
    }
  };

  const loadFromHistory = (item: HistoryItem) => {
    setResult(item.result);
    setSelectedModel(item.model);
    setCurrentHistoryId(item.id);
    if (item.originalImage) {
      setImage({ url: item.originalImage, base64: item.originalImage.split(',')[1] || '', type: 'image/jpeg' });
    } else {
      setImage({ url: 'history_fallback', base64: '', type: 'image/jpeg' });
    }
    setState('VIEWING');
  };

  const handlePreloadModel = async () => {
    setIsPreloading(true);
    setPreloadProgress(0);
    const success = await preloadModel((p) => {
      setPreloadProgress(p);
    });
    if (success) {
      setModelReady(true);
    }
    setIsPreloading(false);
  };

  const deleteHistoryItem = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    await db.history.delete(id);
  };

  const [isDownloading, setIsDownloading] = useState(false);

  const downloadPDF = async () => {
    if (!result || !image) return;
    setIsDownloading(true);
    
    try {
      const pdf = new jsPDF({
        orientation: 'p',
        unit: 'px',
      });

      const pagesToProcess = image.type === 'application/pdf' ? pdfPages : [image.url];

      for (let i = 0; i < pagesToProcess.length; i++) {
        const pageData = result.pages.find(p => p.pageNumber === i + 1);
        if (!pageData) continue;

        const img = new Image();
        img.src = pagesToProcess[i];
        await new Promise((resolve) => (img.onload = resolve));

        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;

        // Draw original
        ctx.drawImage(img, 0, 0);

        // Draw bubbles
        pageData.bubbles.forEach((bubble) => {
          const bWidth = bubble.width * canvas.width;
          const bHeight = bubble.height * canvas.height;
          const bx = bubble.x * canvas.width - bWidth / 2;
          const by = bubble.y * canvas.height - bHeight / 2;

          // Background
          ctx.fillStyle = `rgba(255, 255, 255, ${opacity})`;
          ctx.fillRect(bx, by, bWidth, bHeight);
          ctx.strokeStyle = '#e2e8f0';
          ctx.lineWidth = 1;
          ctx.strokeRect(bx, by, bWidth, bHeight);

          // Text
          ctx.fillStyle = '#0f172a';
          ctx.font = `bold ${fontSize * (canvas.width / 800)}px Noto Sans Arabic, Inter, sans-serif`; // Scale font
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          
          // Basic text wrapping for canvas
          const words = bubble.translatedText.split(' ');
          let line = '';
          const lines = [];
          const maxWidth = bWidth * 0.9;
          const lineHeight = fontSize * (canvas.width / 800) * 1.2;

          for (let n = 0; n < words.length; n++) {
            const testLine = line + words[n] + ' ';
            const metrics = ctx.measureText(testLine);
            const testWidth = metrics.width;
            if (testWidth > maxWidth && n > 0) {
              lines.push(line);
              line = words[n] + ' ';
            } else {
              line = testLine;
            }
          }
          lines.push(line);

          const totalTextHeight = lines.length * lineHeight;
          let startY = bubble.y * canvas.height - totalTextHeight / 2 + lineHeight / 2;

          lines.forEach((l) => {
            ctx.fillText(l.trim(), bubble.x * canvas.width, startY);
            startY += lineHeight;
          });
        });

        if (i > 0) pdf.addPage([canvas.width, canvas.height], canvas.width > canvas.height ? 'l' : 'p');
        else {
          pdf.deletePage(1);
          pdf.addPage([canvas.width, canvas.height], canvas.width > canvas.height ? 'l' : 'p');
        }
        
        pdf.addImage(canvas.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, canvas.width, canvas.height);
      }

      pdf.save(`manga-overset-${new Date().getTime()}.pdf`);
    } catch (err) {
      console.error("PDF Export Error:", err);
      alert("حدث خطأ أثناء تصدير الملف.");
    } finally {
      setIsDownloading(false);
    }
  };

  const handleFileUpload = async (file: File) => {
    const isPDF = file.type === 'application/pdf';
    const isImage = file.type.startsWith('image/');
    
    if (!isPDF && !isImage) {
      setError('يرجى تحميل ملف صالح (PNG, JPG, PDF)');
      return;
    }

    setState('UPLOADING');
    setError(null);
    setCurrentPage(0);
    setPdfPages([]);

    const reader = new FileReader();
    reader.onload = async (e) => {
      const arrayBuffer = e.target?.result as ArrayBuffer;
      
      // Robust base64 conversion
      const blob = new Blob([arrayBuffer]);
      const dataUrl = await new Promise<string>((resolve) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as string);
        r.readAsDataURL(blob);
      });
      const base64 = dataUrl.split(',')[1];
      
      if (!isOnline || selectedModel === 'local-compute-ocr') {
        // Offline OCR Mode - Device Compute Resource
        setState('PROCESSING');
        try {
              const { createWorker } = await import('tesseract.js');
              const worker = await createWorker('eng', 1, {
                logger: m => console.log(m),
                errorHandler: e => console.error(e),
              }); 
          
          if (isPDF) {
            const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise;
            setTotalPdfPages(pdf.numPages);
            const totalPages = pdf.numPages;
            const offlinePages: PageResult[] = [];
            setImage({ url: 'pdf_mode', base64: '', type: file.type });

            for (let i = 0; i < totalPages; i++) {
              setCurrentPage(i);
              const page = await pdf.getPage(i + 1);
              const scale = ocrQuality === 'accurate' ? 2.0 : 1.0;
              const viewport = page.getViewport({ scale });
              const canvas = document.createElement('canvas');
              const ctx = canvas.getContext('2d');
              canvas.height = viewport.height;
              canvas.width = viewport.width;
              
              if (ctx) {
                await page.render({ canvasContext: ctx, viewport, canvas }).promise;
                const pageBase64 = canvas.toDataURL('image/jpeg', 0.8);
                setPdfPages(prev => [...prev, pageBase64]);

                const ret = await worker.recognize(pageBase64);
                const data = ret.data as any;
                const paragraphs = data.paragraphs || [];
                const w = data.width || 1;
                const h = data.height || 1;

                const transBubbles = await Promise.all(paragraphs.map(async (para: any, pIdx: number) => {
                  const translated = await translateTextLocal(para.text, (p) => setModelProgress(Math.round(p)));
                  return {
                    id: `offline-${i}-${pIdx}-${crypto.randomUUID()}`,
                    originalText: para.text,
                    translatedText: translated,
                    x: (para.bbox.x0 + para.bbox.x1) / (2 * w),
                    y: (para.bbox.y0 + para.bbox.y1) / (2 * h),
                    width: (para.bbox.x1 - para.bbox.x0) / w,
                    height: (para.bbox.y1 - para.bbox.y0) / h
                  };
                }));

                offlinePages.push({
                  pageNumber: i + 1,
                  bubbles: transBubbles
                });

                // Progressive UI update
                setResult({ pages: [...offlinePages] });
                if (i === 0) setState('VIEWING');
              }
            }
            await worker.terminate();
            setState('VIEWING');
            saveToHistory(file.name, { pages: offlinePages }, selectedModel, 'pdf_placeholder');
          } else {
            // Image Offline OCR
            let ocrSource: string | HTMLCanvasElement = `data:${file.type};base64,${base64}`;
            
            if (ocrQuality === 'accurate') {
              const img = new Image();
              await new Promise((resolve) => {
                img.onload = resolve;
                img.src = ocrSource as string;
              });
              
              const canvas = document.createElement('canvas');
              const ctx = canvas.getContext('2d');
              canvas.width = img.width * 2;
              canvas.height = img.height * 2;
              ctx?.drawImage(img, 0, 0, canvas.width, canvas.height);
              ocrSource = canvas;
            }

            const ret = await worker.recognize(ocrSource);
            await worker.terminate();
            
            const data = ret.data as any;
            const paragraphs = data.paragraphs || [];
            const width = data.width || 1;
            const height = data.height || 1;

            const transBubbles = await Promise.all(paragraphs.map(async (para: any, pIdx: number) => {
              const translated = await translateTextLocal(para.text, (p) => setModelProgress(Math.round(p)));
              return {
                id: `offline-${pIdx}-${crypto.randomUUID()}`,
                originalText: para.text,
                translatedText: translated,
                x: (para.bbox.x0 + para.bbox.x1) / (2 * width),
                y: (para.bbox.y0 + para.bbox.y1) / (2 * height),
                width: (para.bbox.x1 - para.bbox.x0) / width,
                height: (para.bbox.y1 - para.bbox.y0) / height
              };
            }));

            const offlineResult: TranslationResult = {
              pages: [{
                pageNumber: 1,
                bubbles: transBubbles
              }]
            };
            
            if (offlineResult.pages[0].bubbles.length === 0) {
              offlineResult.pages[0].bubbles.push({
                id: crypto.randomUUID(),
                originalText: ret.data.text,
                translatedText: "[وضع محلي] لم يتم اكتشاف فقاعات محددة. انقر هنا للكتابة يدوياً.",
                x: 0.5, y: 0.5, width: 0.8, height: 0.3
              });
            }
            const url = URL.createObjectURL(file);
            setImage({ url, base64, type: file.type });
            setResult(offlineResult);
            setState('VIEWING');
            saveToHistory(file.name, offlineResult, selectedModel, dataUrl);
          }
          return;
        } catch (e) {
          console.error("Offline OCR failed", e);
          setError("فشل محرك المعالجة المحلي (WASM). يرجى التأكد من تحديث المتصفح وتوفر الذاكرة الكافية.");
          setState('ERROR');
          return;
        }
      }
      
      if (isPDF) {
        try {
          const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise;
          const pages: string[] = [];
          
          setState('PROCESSING');
          setTotalPdfPages(pdf.numPages);
          const totalPages = pdf.numPages;
          const batchSize = 2; // Smaller batch for faster initial view
          const allPages: PageResult[] = [];

          // Set basic image state so we can transition to VIEWING sooner
          setImage({ url: 'pdf_mode', base64: '', type: file.type });
          let hasSwitchedToViewing = false;

          for (let i = 0; i < totalPages; i += batchSize) {
            const currentBatchRendered: string[] = [];
            
            // Loop for rendering batch
            for (let j = 0; j < batchSize && (i + j) < totalPages; j++) {
              const pageNum = i + j + 1;
              const page = await pdf.getPage(pageNum);
              const viewport = page.getViewport({ scale: 1.1 });
              const canvas = document.createElement('canvas');
              const context = canvas.getContext('2d');
              canvas.height = viewport.height;
              canvas.width = viewport.width;
              if (context) {
                await page.render({ canvasContext: context, viewport, canvas }).promise;
                const pageBase64 = canvas.toDataURL('image/jpeg', 0.7);
                currentBatchRendered.push(pageBase64);
                setPdfPages(prev => [...prev, pageBase64]);
                canvas.width = 0; canvas.height = 0;
              }
            }

            setCurrentPage(i); // UI Progress
            
            try {
              const batchBase64Clean = currentBatchRendered.map(p => p.split(',')[1]);
              const translation = await translateMangaPage(batchBase64Clean, 'image/jpeg', selectedModel);
              
              setQuotaWarning(false);
              const batchResults: PageResult[] = [];
              if (translation.pages) {
                translation.pages.forEach((p, idx) => {
                  const actualPageNum = i + idx + 1;
                  const res = {
                    pageNumber: actualPageNum,
                    bubbles: p.bubbles
                  };
                  batchResults.push(res);
                  allPages.push(res);
                });
              }

              // Update result incrementally
              setResult(prev => {
                const newPages = prev ? [...prev.pages] : [];
                batchResults.forEach(br => {
                   const existingIdx = newPages.findIndex(ep => ep.pageNumber === br.pageNumber);
                   if (existingIdx !== -1) newPages[existingIdx] = br;
                   else newPages.push(br);
                });
                return { pages: newPages.sort((a, b) => a.pageNumber - b.pageNumber) };
              });

              // Transition to viewing as soon as we have any result
              if (!hasSwitchedToViewing) {
                setState('VIEWING');
                setCurrentPage(0);
                hasSwitchedToViewing = true;
              }

              // Added mandatory delay between batches to stay under rate limits
              await new Promise(resolve => setTimeout(resolve, 3000));
            } catch (err: any) {
              console.error(`Batch error at page ${i + 1}:`, err);
              const errMsg = err.message || "Unknown error";
              const lowerMsg = errMsg.toLowerCase();
              
              if (
                lowerMsg.includes('key') || 
                lowerMsg.includes('configured') || 
                lowerMsg.includes('quota') || 
                lowerMsg.includes('balance') || 
                lowerMsg.includes('credit') ||
                lowerMsg.includes('insufficient') ||
                lowerMsg.includes('auth') ||
                lowerMsg.includes('limit') ||
                lowerMsg.includes('exhausted') ||
                lowerMsg.includes('429')
              ) {
                if (lowerMsg.includes('quota') || lowerMsg.includes('limit') || lowerMsg.includes('exhausted') || lowerMsg.includes('429')) {
                  setQuotaWarning(true);
                }
                setError(`تنبيه (حصة الاستخدام): تم تجاوز معدل الطلبات المسموح به. يرجى الانتظار دقيقة أو التبديل إلى 'الوضع المحلي' لاستخدام موارد جهازك بدلاً من السحاب.`);
                setState('ERROR');
                return;
              }
              
              // Longer delay between batches to stay under 15 RPM limit (Free Tier)
              await new Promise(resolve => setTimeout(resolve, 3500));

              // Fill with empty bubbles
              const fallbackBatchResults: PageResult[] = currentBatchRendered.map((_, idx) => ({
                pageNumber: i + idx + 1,
                bubbles: []
              }));
              allPages.push(...fallbackBatchResults);
              
              setResult(prev => ({
                 pages: [...(prev?.pages || []), ...fallbackBatchResults].sort((a,b) => a.pageNumber - b.pageNumber)
              }));
              
              if (!hasSwitchedToViewing) {
                setState('VIEWING');
                hasSwitchedToViewing = true;
              }
            }
          }

          saveToHistory(file.name, { pages: allPages.sort((a, b) => a.pageNumber - b.pageNumber) }, selectedModel);
        } catch (err) {
          console.error("PDF Render Error:", err);
          setError("تعذر معالجة ملف PDF. يرجى التأكد من أن الملف غير محمي بكلمة مرور.");
          setState('ERROR');
        }
      } else {
        const url = URL.createObjectURL(file);
        setImage({ url, base64, type: file.type });
        setState('PROCESSING');
        try {
          const translation = await translateMangaPage(base64, file.type, selectedModel);
          setQuotaWarning(false);
          setResult(translation);
          setState('VIEWING');
          saveToHistory(file.name, translation, selectedModel, dataUrl); // Save full image to IndexedDB
        } catch (err: any) {
          console.error(err);
          const errMsg = err.message || 'فشل في ترجمة الصفحة. يرجى المحاولة مرة أخرى.';
          const lowerMsg = errMsg.toLowerCase();

          if (
            lowerMsg.includes('key') || 
            lowerMsg.includes('configured') || 
            lowerMsg.includes('quota') || 
            lowerMsg.includes('balance') || 
            lowerMsg.includes('credit') ||
            lowerMsg.includes('insufficient') ||
            lowerMsg.includes('auth') ||
            lowerMsg.includes('limit') ||
            lowerMsg.includes('exhausted') ||
            lowerMsg.includes('429')
          ) {
            if (lowerMsg.includes('quota') || lowerMsg.includes('limit') || lowerMsg.includes('exhausted') || lowerMsg.includes('429')) {
              setQuotaWarning(true);
            }
            setError(`خطأ تقني: ${errMsg}. تأكد من إعداد مفاتيح API الخاصة بك والتحقق من الرصيد.`);
          } else {
            setError(errMsg);
          }
          setState('ERROR');
        }
      }
    };
    
    if (isPDF || isImage) {
      reader.readAsArrayBuffer(file);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) handleFileUpload(file);
  };

  const reset = () => {
    if (image?.url) URL.revokeObjectURL(image.url);
    setImage(null);
    setResult(null);
    setState('IDLE');
    setError(null);
    setCurrentHistoryId(null);
  };

  useEffect(() => {
    if (state === 'VIEWING' && result && currentHistoryId) {
      const timer = setTimeout(async () => {
        await db.history.update(currentHistoryId, { result });
      }, 1000);
      return () => clearTimeout(timer);
    }
  }, [result, state, currentHistoryId]);

  return (
    <div className="h-screen flex flex-col bg-slate-950 font-sans text-slate-100 overflow-hidden" dir="rtl">
      <Header isOnline={isOnline} />

      <main className="flex-1 flex overflow-hidden">
        <AnimatePresence mode="wait">
          {state === 'IDLE' && (
            <motion.div 
              key="idle"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, y: 10 }}
              className="flex-1 overflow-y-auto custom-scrollbar bg-slate-900"
            >
              <div className="min-h-full flex flex-col items-center justify-start p-8 py-20 pb-32">
                <div className="max-w-2xl w-full text-center">
                <div className="w-20 h-20 bg-indigo-600/10 rounded-2xl flex items-center justify-center mb-8 border border-indigo-500/20 mx-auto shadow-lg">
                  <Upload className="w-8 h-8 text-indigo-500" />
                </div>
                <h2 className="text-4xl font-black mb-6 tracking-tight">
                   ترجم المانجا المفضلة لديك فوراً
                </h2>
                <p className="text-slate-400 mb-8 leading-relaxed text-lg max-w-xl mx-auto">
                  قم برفع صورة لصفحة المانجا أو المانهوا، وسيقوم الذكاء الاصطناعي باكتشاف النصوص وترجمتها إلى العربية فوق الفقاعات الأصلية.
                </p>

                {/* Model Selection */}
                <div className="w-full max-w-lg mb-8 relative">
                  {!isOnline && (
                    <div className="mb-4 p-3 bg-red-500/10 border border-red-500/20 rounded-xl flex items-center gap-3 text-red-500">
                      <WifiOff className="w-5 h-5 flex-shrink-0" />
                      <div className="text-right">
                        <p className="text-xs font-bold">أنت الآن تعمل بدون إنترنت</p>
                        <p className="text-[10px] opacity-80">يمكنك تصفح سجل الترجمات القديمة فقط. الترجمة الجديدة تتطلب اتصالاً.</p>
                      </div>
                    </div>
                  )}
                  <div className="flex items-center gap-2 mb-4 text-slate-500 justify-center">
                    <Settings className="w-4 h-4" />
                    <span className="text-[10px] font-bold uppercase tracking-[0.2em]">اختر محرك الذكاء الاصطناعي</span>
                  </div>
                  <ModelSelector selectedModel={selectedModel} setSelectedModel={setSelectedModel} />
                  
                  {selectedModel === 'local-compute-ocr' && (
                    <motion.div 
                      initial={{ opacity: 0, y: -10 }} 
                      animate={{ opacity: 1, y: 0 }}
                      className="mt-6 p-4 bg-indigo-500/5 border border-indigo-500/10 rounded-2xl space-y-4"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Settings className="w-3 h-3 text-indigo-400" />
                          <h4 className="text-[10px] font-black uppercase tracking-widest text-indigo-400">إعدادات التعوف (OCR)</h4>
                        </div>
                        <div className="flex bg-slate-800 p-1 rounded-xl border border-slate-700">
                          <button
                            onClick={() => setOcrQuality('fast')}
                            className={`px-4 py-1.5 text-[10px] font-bold rounded-lg transition-all ${ocrQuality === 'fast' ? 'bg-indigo-600 text-white shadow-lg' : 'text-slate-400 hover:text-slate-200'}`}
                          >
                            سريع
                          </button>
                          <button
                            onClick={() => setOcrQuality('accurate')}
                            className={`px-4 py-1.5 text-[10px] font-bold rounded-lg transition-all ${ocrQuality === 'accurate' ? 'bg-indigo-600 text-white shadow-lg' : 'text-slate-400 hover:text-slate-200'}`}
                          >
                            دقيق
                          </button>
                        </div>
                      </div>
                      
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div 
                          onClick={() => setOcrQuality('fast')}
                          className={`p-3 rounded-xl border cursor-pointer transition-all ${ocrQuality === 'fast' ? 'bg-indigo-500/10 border-indigo-500/30 ring-1 ring-indigo-500/20' : 'bg-slate-900/50 border-slate-800 opacity-60 hover:opacity-100'}`}
                        >
                          <div className="flex items-center gap-1.5 mb-2">
                            <div className="w-5 h-5 rounded-full bg-slate-800 flex items-center justify-center">
                              <WifiOff className="w-2.5 h-2.5 text-indigo-400" />
                            </div>
                            <span className="text-[10px] font-black text-slate-200 uppercase tracking-tighter">سريع (نصف الدقة)</span>
                          </div>
                          <p className="text-[9px] text-slate-400 leading-relaxed font-medium">
                            سرعة معالجة عالية. ممتاز للنصوص الواضحة والمباشرة. يقلل من استهلاك موارد الجهاز.
                          </p>
                        </div>
                        <div 
                          onClick={() => setOcrQuality('accurate')}
                          className={`p-3 rounded-xl border cursor-pointer transition-all ${ocrQuality === 'accurate' ? 'bg-green-500/10 border-green-500/30 ring-1 ring-green-500/20' : 'bg-slate-900/50 border-slate-800 opacity-60 hover:opacity-100'}`}
                        >
                          <div className="flex items-center gap-1.5 mb-2">
                            <div className="w-5 h-5 rounded-full bg-slate-800 flex items-center justify-center">
                              <Sparkles className="w-2.5 h-2.5 text-green-400" />
                            </div>
                            <span className="text-[10px] font-black text-slate-200 uppercase tracking-tighter">دقيق (دقة مضاعفة)</span>
                          </div>
                          <p className="text-[9px] text-slate-400 leading-relaxed font-medium">
                            تحليل أعمق للصورة. أفضل للخطوط الصغيرة والمعقدة. قد يكون أبطأ في المعالجة.
                          </p>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </div>

                <div className="w-full max-w-lg mb-6 p-4 bg-slate-900/50 border border-slate-800 rounded-2xl flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className={`p-2 rounded-xl border ${keepAwake ? 'bg-indigo-500/10 border-indigo-500/20 text-indigo-400' : 'bg-slate-800 border-slate-700 text-slate-500'}`}>
                      {keepAwake ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                    </div>
                    <div className="text-right">
                      <p className="text-xs font-bold text-slate-200">إبقاء الشاشة يقظة</p>
                      <p className="text-[10px] text-slate-500">منع انطفاء الشاشة أتوماتيكياً أثناء الترجمات الطويلة</p>
                    </div>
                  </div>
                  <button 
                    onClick={() => setKeepAwake(!keepAwake)}
                    className={`relative w-12 h-6 rounded-full transition-colors duration-200 focus:outline-none ${keepAwake ? 'bg-indigo-600' : 'bg-slate-700'}`}
                  >
                    <div className={`absolute top-1 left-1 bg-white w-4 h-4 rounded-full transition-transform duration-200 ${keepAwake ? 'translate-x-6' : 'translate-x-0'}`} />
                  </button>
                </div>

                <div 
                  className="w-full aspect-[16/7] border-2 border-dashed border-slate-800 rounded-3xl flex flex-col items-center justify-center gap-4 hover:border-indigo-500/50 hover:bg-indigo-500/[0.03] transition-all cursor-pointer group bg-slate-950/30"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <div className="bg-slate-800 p-4 rounded-2xl group-hover:bg-indigo-600/20 transition-colors">
                    <FileText className="w-8 h-8 text-slate-500 group-hover:text-indigo-400" />
                  </div>
                  <div className="text-center">
                    <p className="text-sm font-bold">اسحب الملف هنا أو انقر للرفع</p>
                    <p className="text-xs text-slate-500 mt-2 font-mono uppercase tracking-widest">Supported: JPG, PNG, WEBP, PDF</p>
                  </div>
                </div>
                
                <input 
                  type="file" 
                  ref={fileInputRef} 
                  className="hidden" 
                  accept="image/*,application/pdf" 
                  onChange={(e) => e.target.files?.[0] && handleFileUpload(e.target.files[0])} 
                />

                {history.length > 0 && (
                  <div className="mt-12 w-full max-w-lg mx-auto">
                    <div className="flex items-center gap-2 mb-4 text-slate-500 justify-between">
                      <div className="flex items-center gap-2">
                        <History className="w-4 h-4" />
                        <span className="text-[10px] font-bold uppercase tracking-[0.2em]">المكتبة المحلية (Stored on Device)</span>
                      </div>
                      <button 
                        onClick={async () => {
                          if (confirm('هل أنت متأكد من مسح جميع السجلات المحلية؟')) {
                            await db.history.clear();
                          }
                        }}
                        className="flex items-center gap-1.5 px-3 py-1 bg-red-500/10 hover:bg-red-500/20 text-red-500 rounded-full text-[9px] font-black uppercase tracking-widest transition-all border border-red-500/20"
                      >
                        <Trash2 className="w-3 h-3" />
                        إفراغ المكتبة
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-3">
                      {history.map((h) => (
                        <div 
                          key={h.id} 
                          onClick={() => loadFromHistory(h)}
                          className="flex items-center justify-between p-4 bg-slate-900 border border-slate-800 rounded-xl text-xs hover:border-indigo-500/50 hover:bg-slate-800/50 transition-all cursor-pointer group"
                        >
                          <div className="flex flex-col gap-1 items-start">
                            <span className="truncate font-semibold text-slate-300 group-hover:text-white transition-colors">{h.name}</span>
                            <div className="flex items-center gap-2">
                              <span className="text-slate-500 text-[10px]">{new Date(h.timestamp).toLocaleString()}</span>
                              <span className="px-1.5 py-0.5 bg-slate-800 rounded text-[9px] text-slate-400">{h.model.split('-')[0]}</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button 
                              onClick={(e) => {
                                if (confirm('هل أنت متأكد من حذف هذا السجل؟')) {
                                  deleteHistoryItem(h.id, e);
                                }
                              }}
                              className="p-2 hover:bg-red-500/10 text-red-500/40 hover:text-red-500 rounded-lg transition-colors border border-transparent hover:border-red-500/20"
                              title="حذف"
                            >
                              <X className="w-4 h-4" />
                            </button>
                            <ArrowRight className="w-4 h-4 text-indigo-500 ml-2 group-hover:translate-x-1 transition-transform" />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
          )}

          {(state === 'PROCESSING' || state === 'UPLOADING') && (
            <motion.div 
              key="processing"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex-1 flex flex-col items-center justify-center gap-8 bg-slate-900"
            >
              <div className="relative">
                <div className="w-24 h-24 border-[6px] border-indigo-500/10 border-t-indigo-600 rounded-full animate-spin" />
                <div className="absolute inset-0 flex items-center justify-center">
                  <Languages className="w-10 h-10 text-indigo-500 animate-pulse" />
                </div>
              </div>
              <div className="text-center space-y-2">
                <h3 className="text-2xl font-black">
                  {(selectedModel === 'local-compute-ocr' || !isOnline) ? 'معالجة محلية (Device Compute)...' : 'جاري المعالجة السحابية...'}
                </h3>
                {keepAwake && (
                  <div className="flex items-center justify-center gap-2 mb-2">
                    <span className="flex items-center gap-1.5 px-2 py-0.5 bg-indigo-500/10 border border-indigo-500/20 rounded-full text-[9px] font-black text-indigo-400 uppercase tracking-widest">
                      <Eye className="w-2.5 h-2.5" />
                      Screen Active
                    </span>
                  </div>
                )}
                {(selectedModel === 'local-compute-ocr' || !isOnline) && (
                  <div className="space-y-4">
                    <p className="text-indigo-400 text-xs font-bold animate-pulse">يتم الآن استخدام قدرات جهازك لتحليل النص بدون إرسال بيانات (MarianMT)</p>
                    {modelProgress > 0 && modelProgress < 100 && (
                      <div className="w-64 h-1.5 bg-slate-800 rounded-full mx-auto overflow-hidden">
                        <div 
                          className="h-full bg-indigo-500 transition-all duration-300" 
                          style={{ width: `${modelProgress}%` }} 
                        />
                        <p className="text-[10px] text-slate-500 mt-2">جاري تحميل حزمة الترجمة: %{modelProgress}</p>
                      </div>
                    )}
                  </div>
                )}
                {image?.type === 'application/pdf' && pdfPages.length === 0 && (
                   <p className="text-indigo-400 text-sm font-bold animate-pulse">جاري استخراج الصفحات من PDF...</p>
                )}
                {image?.type === 'application/pdf' && totalPdfPages > 0 && (
                   <p className="text-indigo-400 text-sm font-bold">جاري ترجمة صفحة {currentPage + 1} من أصل {totalPdfPages} ...</p>
                )}
                <p className="text-slate-500 text-sm max-w-sm mx-auto">يقوم محرك الذكاء الاصطناعي بتحليل البنية والترجمة الفورية لكل صفحة.</p>
              </div>
              <div className="flex gap-4 text-[10px] text-slate-500 font-bold uppercase tracking-widest">
                <span className="flex items-center gap-2 px-3 py-1 bg-slate-800 rounded-full border border-slate-700"><CheckCircle2 className="w-3 h-3 text-emerald-500" /> Scanning</span>
                <span className="flex items-center gap-2 px-3 py-1 bg-slate-800 rounded-full border border-slate-700"><Loader2 className="w-3 h-3 animate-spin text-indigo-500" /> OCR</span>
                <span className="flex items-center gap-2 px-3 py-1 bg-slate-800/40 rounded-full opacity-50">Translation</span>
              </div>
            </motion.div>
          )}

          {state === 'VIEWING' && image && result && (
            <motion.div 
              key="view"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex-1 flex overflow-hidden"
            >
              {/* Workspace */}
              <div className="flex-1 bg-slate-900 p-4 md:p-8 flex flex-col items-center justify-center relative overflow-hidden">
                <div className="relative h-full w-full flex items-center justify-center overflow-auto custom-scrollbar py-12">
                  <div className="relative inline-block shadow-[0_0_100px_rgba(0,0,0,0.5)] rounded-sm">
                    <img 
                      src={image.url.startsWith('data:image') ? image.url : (image.url === 'history_fallback' ? 'https://images.unsplash.com/photo-1614850523296-d8c1af93d400?q=80&w=1000&auto=format&fit=crop' : (image.type === 'application/pdf' ? pdfPages[currentPage] : image.url))} 
                      alt="Manga Page"
                      className={`max-w-none block max-h-[85vh] ${image.url === 'history_fallback' ? 'grayscale opacity-20' : ''}`}
                    />
                    
                    {image.url === 'history_fallback' && (
                      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                        <div className="text-center p-8 bg-slate-950/80 backdrop-blur-xl rounded-2xl border border-slate-800 border-dashed">
                          <ImageIcon className="w-12 h-12 text-slate-700 mx-auto mb-4" />
                          <p className="text-sm font-bold text-slate-400">الصورة الأصلية لسجل الترجمة هذا غير متوفرة</p>
                          <p className="text-[10px] text-slate-600 mt-2">نحن لا نخزن الصور في ذاكرة المتصفح لتوفير المساحة</p>
                        </div>
                      </div>
                    )}
                    
                    {!showOriginal && result.pages.find(p => p.pageNumber === currentPage + 1)?.bubbles.map((bubble) => (
                      <div
                        key={bubble.id}
                        onClick={() => setEditingBubbleId(bubble.id)}
                        className={`manga-overlay manga-bubble-bg cursor-pointer hover:ring-2 hover:ring-indigo-500 transition-shadow ${editingBubbleId === bubble.id ? 'ring-2 ring-indigo-500 z-50' : ''}`}
                        style={{
                          left: `${bubble.x * 100}%`,
                          top: `${bubble.y * 100}%`,
                          width: `${bubble.width * 100}%`,
                          height: `${bubble.height * 100}%`,
                          fontSize: `${fontSize}px`,
                          opacity: opacity,
                          transform: 'translate(-50%, -50%)',
                        }}
                      >
                        {editingBubbleId === bubble.id ? (
                          <textarea
                            autoFocus
                            className="w-full h-full bg-transparent text-slate-900 font-bold text-center resize-none focus:outline-none custom-scrollbar"
                            value={bubble.translatedText}
                            onClick={(e) => e.stopPropagation()}
                            onBlur={() => setEditingBubbleId(null)}
                            onChange={(e) => {
                              const newText = e.target.value;
                              setResult(prev => {
                                if (!prev) return null;
                                const newPages = [...prev.pages];
                                const pageIdx = newPages.findIndex(p => p.pageNumber === currentPage + 1);
                                if (pageIdx !== -1) {
                                  const bubbleIdx = newPages[pageIdx].bubbles.findIndex(b => b.id === bubble.id);
                                  if (bubbleIdx !== -1) {
                                    newPages[pageIdx].bubbles[bubbleIdx].translatedText = newText;
                                  }
                                }
                                return { ...prev, pages: newPages };
                              });
                            }}
                          />
                        ) : (
                          bubble.translatedText
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Pagination if PDF */}
                {image.type === 'application/pdf' && pdfPages.length > 1 && (
                  <div className="absolute top-10 left-1/2 -translate-x-1/2 bg-slate-950/80 backdrop-blur-xl border border-slate-800 rounded-2xl p-2 flex flex-col items-center gap-2 shadow-2xl">
                    <div className="flex items-center gap-4">
                      <button 
                        onClick={() => setCurrentPage(Math.max(0, currentPage - 1))}
                        disabled={currentPage === 0}
                        className="p-2 hover:bg-slate-800 rounded-xl disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                      >
                        <ChevronRight className="w-5 h-5" />
                      </button>
                      <span className="text-xs font-black tracking-widest uppercase">
                        Page {currentPage + 1} / {pdfPages.length}
                      </span>
                      <button 
                        onClick={() => setCurrentPage(Math.min(pdfPages.length - 1, currentPage + 1))}
                        disabled={currentPage === pdfPages.length - 1}
                        className="p-2 hover:bg-slate-800 rounded-xl disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                      >
                        <ChevronLeft className="w-5 h-5" />
                      </button>
                    </div>
                    {/* Background Progress */}
                    {result.pages.length < totalPdfPages && (
                      <div className="px-3 py-1 bg-indigo-500/10 rounded-full flex items-center gap-2">
                        <Loader2 className="w-3 h-3 animate-spin text-indigo-500" />
                        <span className="text-[9px] text-indigo-400 font-bold uppercase tracking-wider">
                          Translating pages ({result.pages.length}/{totalPdfPages})
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* Floating Controls */}
                <div className="absolute bottom-10 left-1/2 -translate-x-1/2 bg-slate-950/80 backdrop-blur-xl border border-slate-800 rounded-2xl p-2.5 flex items-center gap-3 shadow-2xl">
                  <button 
                    onClick={() => setShowOriginal(!showOriginal)}
                    className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-black transition-all ${showOriginal ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/30' : 'hover:bg-slate-800 text-slate-400'}`}
                  >
                    {showOriginal ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                    {showOriginal ? 'عرض الأصل' : 'عرض الترجمة'}
                  </button>
                  <div className="w-px h-6 bg-slate-800" />
                  <button 
                    onClick={downloadPDF}
                    disabled={isDownloading}
                    className="flex items-center gap-2 px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-black transition-all disabled:opacity-50 disabled:cursor-wait"
                  >
                    {isDownloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                    {isDownloading ? 'جاري التصدير...' : 'تحميل PDF'}
                  </button>
                  <div className="w-px h-6 bg-slate-800" />
                  <button 
                    onClick={reset}
                    className="p-2.5 hover:bg-red-500/20 hover:text-red-500 rounded-xl text-slate-500 transition-all"
                    title="Start New Session"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Top Left Sidebar Toggle */}
              <div className="fixed top-8 left-8 z-50">
                <button 
                  onClick={() => setShowSidebar(!showSidebar)}
                  className={`p-3 rounded-2xl transition-all shadow-2xl border ${showSidebar ? 'bg-indigo-600 text-white border-indigo-500' : 'bg-slate-900/80 backdrop-blur-xl text-slate-400 border-slate-800'}`}
                  title={showSidebar ? "إخفاء التفاصيل" : "عرض التفاصيل"}
                >
                  {showSidebar ? <X className="w-5 h-5" /> : <ChevronRight className="w-5 h-5" />}
                </button>
              </div>

              {/* Sidebar */}
              <AnimatePresence>
                {showSidebar && (
                  <motion.aside 
                    initial={{ x: 380, opacity: 0 }}
                    animate={{ x: 0, opacity: 1 }}
                    exit={{ x: 380, opacity: 0 }}
                    transition={{ type: 'spring', damping: 25, stiffness: 200 }}
                    className="w-[380px] bg-slate-950 border-l border-slate-800 p-8 flex flex-col gap-8 shrink-0 overflow-y-auto custom-scrollbar"
                  >
                    <section className="space-y-4">
                      <h3 className="text-[10px] font-black text-indigo-400 uppercase tracking-[0.2em] flex items-center gap-2">
                        <Settings className="w-4 h-4" />
                        محرك الترجمة والمعالجة
                      </h3>
                      
                      {selectedModel === 'local-compute-ocr' && (
                        <div className="p-4 bg-indigo-500/5 border border-indigo-500/20 rounded-2xl mb-4">
                          <p className="text-xs font-bold text-indigo-400 mb-1 flex items-center gap-2">
                            <Sparkles className="w-3 h-3" />
                            وضع المعالجة المحلية نشط
                          </p>
                          <p className="text-[10px] text-slate-500 leading-relaxed">
                            يتم الآن استخدام موارد جهازك (WASM) لتحليل الصور. هذا الوضع لا يستهلك حصص الإنترنت ويضمن خصوصية كاملة.
                          </p>
                        </div>
                      )}

                      <ModelSelector selectedModel={selectedModel} setSelectedModel={setSelectedModel} />
                    </section>

                    <section className="space-y-4">
                      <h3 className="text-[10px] font-black text-indigo-400 uppercase tracking-[0.2em] flex items-center gap-2">
                        <Download className="w-4 h-4" />
                        حزمة الترجمة المحلية (Offline)
                      </h3>
                      
                      <div className="p-4 bg-slate-900 rounded-2xl border border-slate-800 space-y-4">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <div className={`w-2 h-2 rounded-full ${modelReady ? 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.5)]' : 'bg-slate-700'}`}></div>
                            <p className="text-xs font-bold text-slate-300">English ➔ Arabic</p>
                          </div>
                          {modelReady ? (
                            <span className="text-[9px] font-black text-green-500 uppercase tracking-widest bg-green-500/10 px-2 py-0.5 rounded-full border border-green-500/20">جاهز للاستخدام</span>
                          ) : isPreloading ? (
                            <span className="text-[9px] font-black text-indigo-400 uppercase tracking-widest animate-pulse">جاري التحميل...</span>
                          ) : (
                            <span className="text-[9px] font-black text-slate-500 uppercase tracking-widest">غير محمل</span>
                          )}
                        </div>

                        {isPreloading && (
                          <div className="space-y-2">
                            <div className="flex justify-between text-[10px] font-bold text-slate-500">
                              <span>جاري تحميل الحزمة (30MB approx.)</span>
                              <span>{Math.round(preloadProgress * 100)}%</span>
                            </div>
                            <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                              <motion.div 
                                className="h-full bg-indigo-500"
                                initial={{ width: 0 }}
                                animate={{ width: `${preloadProgress * 100}%` }}
                              />
                            </div>
                          </div>
                        )}

                        {!modelReady && !isPreloading && (
                          <button 
                            onClick={handlePreloadModel}
                            className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-black transition-all shadow-lg shadow-indigo-600/20 flex items-center justify-center gap-2"
                          >
                            <Download className="w-3.5 h-3.5" />
                            تحميل حزمة الترجمة الآن
                          </button>
                        )}

                        {modelReady && (
                          <p className="text-[10px] text-slate-500 leading-relaxed italic">
                            تم تحميل الحزمة بنجاح. يمكنك الآن الترجمة في "الوضع المحلي" حتى بدون اتصال بالإنترنت.
                          </p>
                        )}
                      </div>
                    </section>

                    <section className="space-y-4">
                      <h3 className="text-[10px] font-black text-indigo-400 uppercase tracking-[0.2em] flex items-center gap-2">
                        <Languages className="w-4 h-4" />
                        Language Mapping
                      </h3>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="p-4 bg-slate-900 rounded-2xl border border-slate-800">
                          <p className="text-[9px] text-slate-500 uppercase font-black mb-1.5 opacity-60">Source</p>
                          <p className="text-sm font-bold">Auto-Detect</p>
                        </div>
                        <div className="p-4 bg-slate-900 rounded-2xl border border-indigo-500/30">
                          <p className="text-[9px] text-indigo-400 uppercase font-black mb-1.5 opacity-80">Target</p>
                          <p className="text-sm font-bold">Arabic</p>
                        </div>
                      </div>
                    </section>

                    <section className="space-y-5">
                      <h3 className="text-[10px] font-black text-indigo-400 uppercase tracking-[0.2em] flex items-center gap-2">
                        <Settings className="w-4 h-4" />
                        Visual Tuning
                      </h3>
                      <div className="space-y-6">
                        <div className="flex flex-col gap-3">
                          <div className="flex justify-between text-[11px] font-bold">
                            <span className="text-slate-400 uppercase tracking-widest">Text Size</span>
                            <span className="text-indigo-400">{fontSize}px</span>
                          </div>
                          <div className="relative flex items-center">
                            <input 
                              type="range" min="8" max="36" step="1" 
                              value={fontSize} 
                              onChange={(e) => setFontSize(Number(e.target.value))}
                              className="w-full accent-indigo-500 h-1.5 bg-slate-800 rounded-full appearance-none cursor-pointer"
                            />
                          </div>
                        </div>

                        <div className="flex flex-col gap-3">
                          <div className="flex justify-between text-[11px] font-bold">
                            <span className="text-slate-400 uppercase tracking-widest">Ink Opacity</span>
                            <span className="text-indigo-400">{Math.round(opacity * 100)}%</span>
                          </div>
                          <div className="relative flex items-center">
                            <input 
                              type="range" min="0.4" max="1" step="0.05" 
                              value={opacity} 
                              onChange={(e) => setOpacity(Number(e.target.value))}
                              className="w-full accent-indigo-500 h-1.5 bg-slate-800 rounded-full appearance-none cursor-pointer"
                            />
                          </div>
                        </div>
                      </div>
                    </section>

                    <section className="flex-1 space-y-4">
                      <h3 className="text-[10px] font-black text-indigo-400 uppercase tracking-[0.2em] flex items-center gap-2">
                        <Type className="w-4 h-4" />
                        Detected Segments ({result.pages.find(p => p.pageNumber === currentPage + 1)?.bubbles.length || 0})
                      </h3>
                      <div className="space-y-3 pr-2">
                        {result.pages.find(p => p.pageNumber === currentPage + 1)?.bubbles.map((b, i) => (
                          <div key={i} className="p-4 bg-slate-900/40 rounded-2xl border border-slate-800/60 hover:bg-slate-900 transition-colors group">
                            <div className="flex justify-between items-center mb-2">
                              <span className="text-[9px] text-slate-600 font-bold uppercase tracking-tighter">Segment {String(i+1).padStart(2, '0')}</span>
                              <span className="text-[10px] text-indigo-500/60 font-mono">X:{Math.round(b.x*100)} Y:{Math.round(b.y*100)}</span>
                            </div>
                            <p className="text-xs text-slate-500 mb-3 font-medium leading-relaxed" dir="ltr">{b.originalText}</p>
                            <p className="text-sm font-bold text-slate-200 border-t border-slate-800/40 pt-3">
                              {b.translatedText}
                            </p>
                          </div>
                        ))}
                      </div>
                    </section>

                    <section className="mt-auto shrink-0">
                      <div className="p-5 bg-indigo-500/5 border border-indigo-500/20 rounded-2xl flex items-center gap-4">
                        <div className="w-10 h-10 bg-indigo-500/20 rounded-xl flex items-center justify-center shrink-0">
                          <CheckCircle2 className="w-5 h-5 text-indigo-400" />
                        </div>
                        <div>
                          <p className="text-xs font-black uppercase tracking-widest text-indigo-300">Neural Engine v3</p>
                          <p className="text-[11px] text-slate-500">{selectedModel} Active</p>
                        </div>
                      </div>
                    </section>
                  </motion.aside>
                )}
              </AnimatePresence>
            </motion.div>
          )}

          {state === 'ERROR' && (
            <motion.div 
              key="error"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              className="flex-1 flex flex-col items-center justify-center p-8 bg-slate-900"
            >
              <div className="w-20 h-20 bg-red-500/10 rounded-2xl flex items-center justify-center mb-6 border border-red-500/20">
                <AlertCircle className="w-8 h-8 text-red-500" />
              </div>
              <div className="max-w-xl text-center">
                <h3 className="text-2xl font-black mb-3">نعتذر، حدث عائق في المعالجة</h3>
                <p className="text-slate-500 text-sm mb-10 leading-relaxed font-medium">{error}</p>
                
                <div className="flex flex-wrap gap-4 justify-center mb-8">
                  <button 
                    onClick={reset}
                    className="px-8 py-3 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-sm font-black transition-all flex items-center gap-2"
                  >
                    <ArrowRight className="w-4 h-4" /> العودة للبداية
                  </button>

                  {quotaWarning && (
                    <button 
                      onClick={() => {
                        setSelectedModel('local-compute-ocr');
                        setQuotaWarning(false);
                        reset();
                      }}
                      className="px-8 py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-sm font-black transition-all shadow-lg shadow-indigo-600/20 flex items-center gap-2 border border-indigo-400/30"
                    >
                      <Sparkles className="w-4 h-4" /> التبديل للوضع المحلي (غير محدود)
                    </button>
                  )}
                </div>

                {quotaWarning && (
                  <div className="p-6 bg-indigo-500/5 border border-indigo-500/10 rounded-3xl text-right">
                    <div className="flex items-start gap-4">
                      <div className="p-3 bg-indigo-500/20 rounded-2xl shrink-0">
                        <Zap className="w-6 h-6 text-indigo-400" />
                      </div>
                      <div>
                        <h4 className="text-sm font-black text-indigo-300 mb-2 uppercase tracking-widest">ما هو وضع المعالجة المحلي؟</h4>
                        <p className="text-xs text-slate-500 leading-relaxed font-medium">
                          خدمات الذكاء الاصطناعي السحابية لها حدود للاستخدام المجاني. 
                          الوضع المحلي يقوم بتشغيل نماذج الترجمة مباشرة على جهازك (WASM)، 
                          وهو مجاني تماماً، غير محدود، ويضمن بقاء بياناتك على جهازك فقط.
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <footer className="h-12 border-t border-slate-900 bg-slate-950 flex items-center px-8 shrink-0">
        <div className="max-w-7xl mx-auto w-full flex justify-between items-center text-[10px] text-slate-600 font-bold uppercase tracking-[0.2em]">
          <div className="flex gap-8">
            <span className="flex items-center gap-2"><div className="w-1 h-1 bg-indigo-500 rounded-full" /> معالجة الموارد المحلية: مفعلة</span>
            <span className="hidden sm:inline">بيئة تشغيل آمنة - تصفح خاص</span>
          </div>
          <p>© 2026 Manga Overset - Immersive Translation Layer</p>
        </div>
      </footer>
    </div>
  );
};

export default App;

