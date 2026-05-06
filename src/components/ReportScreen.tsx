import React, { useState, useRef } from 'react';
import { Camera, Image as ImageIcon, Mic, Send, X, Loader2, Circle, ShieldAlert, Activity, Lightbulb, Zap, CloudUpload } from 'lucide-react';
import Webcam from 'react-webcam';
import { Button } from './ui/button';
import { Textarea } from './ui/textarea';
import { Card, CardContent } from './ui/card';
import { motion, AnimatePresence } from 'motion/react';
import { analyzeReport } from '../services/gemini';
import { db, storage, auth } from '../lib/firebase';
import { collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from './ui/dialog';
import { Badge } from './ui/badge';
import { AIReportAnalysis } from '../types';

export default function ReportScreen() {
  const [text, setText] = useState('');
  const [media, setMedia] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [analysis, setAnalysis] = useState<AIReportAnalysis | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [showWebcam, setShowWebcam] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<any>(null);
  const webcamRef = useRef<Webcam>(null);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const file = e.dataTransfer.files[0];
      if (file.size > 50 * 1024 * 1024) {
        toast.error("Ukuran file maksimal adalah 50MB");
        return;
      }
      if (file.type.startsWith('image/') || file.type.startsWith('video/')) {
        handleMediaSelect({ target: { files: [file] } } as any);
      } else {
        toast.error("Hanya file gambar atau video yang didukung");
      }
    }
  };

  const videoConstraints = {
    width: 1280,
    height: 720,
    facingMode: "environment"
  };

  // Load saved state on mount
  React.useEffect(() => {
    const savedText = localStorage.getItem('suarakita_draft_text');
    const savedPreview = localStorage.getItem('suarakita_draft_preview');
    
    if (savedText) setText(savedText);
    if (savedPreview) {
      setPreview(savedPreview);
      const savedType = localStorage.getItem('suarakita_draft_media_type') || 'image/jpeg';
      
      // Convert dataURL to Blob/File manually to avoid using global fetch() on local data
      const parts = savedPreview.split(',');
      const bstr = atob(parts[1]);
      let n = bstr.length;
      const u8arr = new Uint8Array(n);
      while (n--) {
        u8arr[n] = bstr.charCodeAt(n);
      }
      const blob = new Blob([u8arr], { type: savedType });
      const file = new File([blob], "draft_media", { type: savedType });
      setMedia(file);
    }
  }, []);

  // Save text on change
  React.useEffect(() => {
    localStorage.setItem('suarakita_draft_text', text);
  }, [text]);

  const handleMediaSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 50 * 1024 * 1024) {
        toast.error("Ukuran file maksimal adalah 50MB");
        return;
      }
      setMedia(file);
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64 = reader.result as string;
        setPreview(base64);
        setShowWebcam(false);
        try {
          localStorage.setItem('suarakita_draft_preview', base64);
          localStorage.setItem('suarakita_draft_media_type', file.type);
        } catch (e) {
          console.warn("Media too large to auto-save in localStorage");
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const capturePhoto = () => {
    const imageSrc = webcamRef.current?.getScreenshot();
    if (imageSrc) {
      setPreview(imageSrc);
      setShowWebcam(false);
      
      // Convert to file manually without using fetch
      const parts = imageSrc.split(',');
      const bstr = atob(parts[1]);
      let n = bstr.length;
      const u8arr = new Uint8Array(n);
      while (n--) {
        u8arr[n] = bstr.charCodeAt(n);
      }
      const blob = new Blob([u8arr], { type: "image/jpeg" });
      const file = new File([blob], "captured_photo.jpg", { type: "image/jpeg" });
      setMedia(file);
      localStorage.setItem('suarakita_draft_media_type', 'image/jpeg');

      try {
        localStorage.setItem('suarakita_draft_preview', imageSrc);
      } catch (e) {
        console.warn("Media too large to auto-save in localStorage");
      }
    }
  };

  const clearDraft = () => {
    setText('');
    setMedia(null);
    setPreview(null);
    setShowWebcam(false);
    localStorage.removeItem('suarakita_draft_text');
    localStorage.removeItem('suarakita_draft_preview');
    localStorage.removeItem('suarakita_draft_media_type');
  };

  const startListening = () => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      toast.error("Browser Anda tidak mendukung Voice-to-Text.");
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = 'id-ID';
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onresult = (event: any) => {
      let interimTranscript = '';
      for (let i = event.resultIndex; i < event.results.length; ++i) {
        if (event.results[i].isFinal) {
          setText(prev => prev + event.results[i][0].transcript + ' ');
        } else {
          interimTranscript += event.results[i][0].transcript;
        }
      }
    };

    recognition.onstart = () => setIsListening(true);
    recognition.onend = () => setIsListening(false);
    recognition.onerror = () => setIsListening(false);

    recognition.start();
    recognitionRef.current = recognition;
  };

  const stopListening = () => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
    }
  };

  const processReportHandler = async () => {
    if (!text && !media) {
      toast.error("Tolong masukkan laporan atau ambil foto.");
      return;
    }

    setIsProcessing(true);
    try {
      let mediaBase64 = '';
      if (media) {
        const reader = new FileReader();
        mediaBase64 = await new Promise((resolve) => {
          reader.onload = () => resolve((reader.result as string).split(',')[1]);
          reader.readAsDataURL(media);
        });
      }

      const result = await analyzeReport(text, mediaBase64, media?.type);
      setAnalysis(result);
      setIsConfirming(true);
    } catch (error) {
      console.error(error);
      toast.error("Gagal menganalisis laporan. Coba lagi.");
    } finally {
      setIsProcessing(false);
    }
  };

  const submitFinalReport = async () => {
    if (!analysis) return;
    setIsProcessing(true);
    setUploadProgress(0);

    try {
      let mediaUrl = '';
      if (media) {
        const mediaRef = ref(storage, `reports/${Date.now()}_${media.name}`);
        const uploadTask = uploadBytesResumable(mediaRef, media);

        mediaUrl = await new Promise((resolve, reject) => {
          uploadTask.on('state_changed', 
            (snapshot) => {
              const progress = (snapshot.bytesTransferred / snapshot.totalBytes) * 100;
              setUploadProgress(Math.round(progress));
            }, 
            (error) => reject(error), 
            async () => {
              const url = await getDownloadURL(uploadTask.snapshot.ref);
              resolve(url);
            }
          );
        });
      } else {
        setUploadProgress(100);
      }

      await addDoc(collection(db, 'reports'), {
        userId: auth.currentUser?.uid || 'anonymous',
        originalText: text,
        aiDescription: analysis.formalDescription,
        mediaUrl,
        urgency: analysis.urgency,
        status: 'Pending',
        createdAt: serverTimestamp(),
      });

      toast.success("Laporan berhasil dikirim!");
      clearDraft();
      setIsConfirming(false);
    } catch (error) {
      console.error(error);
      toast.error("Gagal mengirim laporan ke server.");
    } finally {
      setIsProcessing(false);
      setUploadProgress(0);
    }
  };

  return (
    <div className="max-w-md mx-auto h-screen bg-background flex flex-col pt-safe px-6 pb-8">
      <header className="py-8 flex flex-col gap-1">
        <h1 className="text-4xl font-logo text-foreground tracking-normal leading-none">
          Suara<span className="text-blue-600">Kita</span>
        </h1>
        <p className="text-[10px] text-muted-foreground font-bold uppercase tracking-widest pl-1">
          Layanan Aspirasi Warga
        </p>
      </header>

      {/* Media Interaction Area */}
      <div 
        className={`relative transition-all duration-300 rounded-[2rem] p-0.5 ${
          isDragging 
          ? 'bg-blue-50 dark:bg-blue-900/10 ring-4 ring-blue-500/20 ring-offset-4 ring-offset-background scale-[1.02]' 
          : ''
        }`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {isDragging && (
          <div className="absolute inset-0 z-50 flex items-center justify-center bg-blue-600/10 rounded-[2rem] border-2 border-dashed border-blue-500 pointer-events-none">
            <div className="flex flex-col items-center gap-2">
              <div className="p-3 bg-background rounded-full shadow-lg text-blue-600">
                <ImageIcon className="w-8 h-8 animate-bounce" />
              </div>
              <span className="text-sm font-bold text-blue-700 dark:text-blue-400 bg-background/80 backdrop-blur px-3 py-1 rounded-full uppercase tracking-tighter">Lepas Lampiran di Sini</span>
            </div>
          </div>
        )}

        {/* Media Preview Area */}
        <AnimatePresence mode="wait">
          {showWebcam ? (
            <motion.div 
              key="webcam"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative w-full aspect-[4/3] rounded-3xl overflow-hidden mb-6 bg-black shadow-sm"
            >
              <Webcam
                audio={false}
                ref={webcamRef}
                screenshotFormat="image/jpeg"
                videoConstraints={videoConstraints}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-x-0 bottom-6 flex justify-center gap-4">
                <Button 
                  variant="destructive" 
                  size="icon" 
                  className="rounded-full shadow-lg h-12 w-12"
                  onClick={() => setShowWebcam(false)}
                >
                  <X className="w-5 h-5" />
                </Button>
                <Button 
                  size="icon" 
                  className="rounded-full bg-white text-slate-900 border-none h-14 w-14 shadow-xl"
                  onClick={capturePhoto}
                >
                  <Circle className="w-8 h-8 fill-red-500 text-red-500" />
                </Button>
              </div>
            </motion.div>
          ) : preview ? (
            <motion.div 
              key="preview"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative w-full aspect-[4/3] rounded-3xl overflow-hidden mb-6 bg-secondary shadow-sm border border-border"
            >
              {media?.type.startsWith('video/') ? (
                <video 
                  src={preview} 
                  className="w-full h-full object-cover" 
                  controls={false}
                  autoPlay 
                  muted 
                  loop
                  playsInline
                />
              ) : (
                <img src={preview} alt="Preview" className="w-full h-full object-cover" />
              )}
              <Button 
                variant="destructive" 
                size="icon" 
                className="absolute top-3 right-3 rounded-xl bg-background/90 text-foreground hover:bg-background backdrop-blur-sm border-none h-8 w-8"
                onClick={clearDraft}
              >
                <X className="w-4 h-4" />
              </Button>
            </motion.div>
          ) : (
            <div className="w-full aspect-[4/3] rounded-3xl border-2 border-dashed border-border flex flex-col items-center justify-center mb-6 bg-secondary text-muted-foreground">
              <ImageIcon className="w-12 h-12 mb-3 opacity-20" />
              <p className="text-[10px] font-bold uppercase tracking-widest opacity-60">Ambil lampiran visual</p>
            </div>
          )}
        </AnimatePresence>

        <div className="grid grid-cols-2 gap-3 mb-8">
          <Button 
            variant="outline" 
            className={`h-12 rounded-xl border-border bg-background shadow-sm text-foreground text-xs font-bold font-sans hover:bg-accent ${showWebcam ? 'ring-2 ring-blue-500' : ''}`}
            onClick={() => setShowWebcam(prev => !prev)}
          >
            <Camera className="w-4 h-4 text-muted-foreground" />
            <span>{showWebcam ? 'TUTUP KAMERA' : 'BUKA KAMERA'}</span>
          </Button>
          <Button 
            variant="outline" 
            className="h-12 rounded-xl border-border bg-background shadow-sm text-foreground text-xs font-bold font-sans hover:bg-accent"
            onClick={() => fileInputRef.current?.click()}
          >
            <ImageIcon className="w-4 h-4 text-muted-foreground" />
            <span>AMBIL GALERI</span>
          </Button>
          <input 
            type="file" 
            hidden 
            ref={fileInputRef} 
            accept="image/*,video/*" 
            onChange={handleMediaSelect} 
          />
        </div>
      </div>

      {/* Report Input Section */}
      <div className="relative flex-1 flex flex-col mb-8">
        <div className="relative h-full">
          <Textarea 
            placeholder="Ceritakan masalah yang Anda temui..."
            className="w-full h-full min-h-[160px] p-5 rounded-2xl border-none bg-secondary focus-visible:ring-2 focus-visible:ring-blue-100/50 transition-all text-base text-foreground resize-none placeholder:text-muted-foreground/50"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          
          <div className="absolute bottom-3 right-3">
            <motion.button
              whileTap={{ scale: 0.9 }}
              onMouseDown={startListening}
              onMouseUp={stopListening}
              onTouchStart={startListening}
              onTouchEnd={stopListening}
              className={`w-12 h-12 rounded-full flex items-center justify-center transition-all ${
                isListening 
                ? 'bg-red-500 shadow-[0_0_20px_rgba(239,68,68,0.4)] scale-110' 
                : 'bg-blue-600 shadow-lg dark:shadow-blue-900/40'
              }`}
            >
              {isListening ? (
                <div className="relative">
                  <Mic className="w-5 h-5 text-white" />
                  <span className="absolute -top-1 -right-1 flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-white"></span>
                  </span>
                </div>
              ) : (
                <Mic className="w-5 h-5 text-white" />
              )}
            </motion.button>
          </div>
        </div>
      </div>

      {/* Submit Button */}
      <Button 
        size="lg" 
        className="w-full h-16 rounded-2xl text-base font-bold bg-foreground text-background hover:opacity-90 shadow-xl dark:shadow-blue-900/10 gap-3 mb-safe transition-all transform active:scale-[0.98]"
        disabled={isProcessing}
        onClick={processReportHandler}
      >
        {isProcessing ? (
          <div className="flex items-center gap-3">
            <Loader2 className="w-5 h-5 animate-spin" />
            <div className="flex flex-col items-start leading-none">
              <span>Mengirim...</span>
              <span className="text-[10px] font-mono opacity-60">{uploadProgress}% Selesai</span>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 font-logo tracking-wider text-lg">
            <span>Kirim Laporan</span>
          </div>
        )}
      </Button>

      {/* Confirmation Dialog (AI Bottom Sheet style) */}
      <Dialog open={isConfirming} onOpenChange={setIsConfirming}>
        <DialogContent className="max-w-[95vw] rounded-t-[32px] rounded-b-none border-t border-border bg-background sm:rounded-t-[32px] p-6 shadow-2xl">
          <div className="w-12 h-1.5 bg-muted rounded-full mx-auto mb-4" />
          
          <DialogHeader className="mb-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 bg-blue-100 dark:bg-blue-950 rounded-lg flex items-center justify-center text-blue-600 dark:text-blue-400 font-bold text-xs">AI</div>
                <DialogTitle className="text-foreground text-base font-bold">Analisis Gemini Pro</DialogTitle>
              </div>
              {uploadProgress > 0 && uploadProgress < 100 && (
                <div className="flex items-center gap-2 px-3 py-1 bg-blue-50 dark:bg-blue-900/20 rounded-full border border-blue-100 dark:border-blue-800">
                  <CloudUpload className="w-3 h-3 text-blue-500 animate-bounce" />
                  <span className="text-[10px] font-black text-blue-700 dark:text-blue-300 tracking-tighter">MENYIAPKAN LAMAN</span>
                </div>
              )}
            </div>
          </DialogHeader>
          
          {/* Enhanced Progress Bar */}
          {uploadProgress > 0 && (
            <div className="px-1 mb-6">
              <div className="flex justify-between items-end mb-2">
                <span className="text-[9px] font-black text-blue-600 dark:text-blue-400 uppercase tracking-widest flex items-center gap-1.5 leading-none">
                  <span className="relative flex h-1.5 w-1.5">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-blue-600"></span>
                  </span>
                  Mengirim Berkas Ke Sistem
                </span>
                <span className="text-[10px] font-mono font-black text-foreground bg-muted px-1.5 py-0.5 rounded leading-none">
                  {uploadProgress}%
                </span>
              </div>
              <div className="h-2.5 w-full bg-muted rounded-full overflow-hidden border border-border relative">
                <motion.div 
                  className="h-full bg-gradient-to-r from-blue-600 via-indigo-500 to-blue-400"
                  initial={{ width: 0 }}
                  animate={{ width: `${uploadProgress}%` }}
                  transition={{ type: "spring", bounce: 0, duration: 0.3 }}
                />
                <div className="absolute inset-0 bg-[linear-gradient(45deg,rgba(255,255,255,0.2)_25%,transparent_25%,transparent_50%,rgba(255,255,255,0.2)_50%,rgba(255,255,255,0.2)_75%,transparent_75%,transparent)] bg-[length:1rem_1rem] animate-[progress_1s_linear_infinite]" />
              </div>
            </div>
          )}

          {analysis && (
            <div className="grid gap-4 mt-2 text-left">
              {/* Urgency Card */}
              <div className={`p-4 rounded-2xl border flex items-start gap-4 transition-colors ${
                analysis.urgency === 'High' 
                ? 'bg-orange-50 dark:bg-orange-950/20 border-orange-100/50 dark:border-orange-900/50' 
                : analysis.urgency === 'Medium'
                ? 'bg-blue-50 dark:bg-blue-950/20 border-blue-100/50 dark:border-blue-900/50'
                : 'bg-muted border-border'
              }`}>
                <div className={`p-2.5 rounded-xl ${
                  analysis.urgency === 'High' ? 'bg-orange-100 dark:bg-orange-900 text-orange-600 dark:text-orange-400' : 
                  analysis.urgency === 'Medium' ? 'bg-blue-100 dark:bg-blue-900 text-blue-600 dark:text-blue-400' : 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                }`}>
                  <ShieldAlert className="w-5 h-5 transition-transform animate-pulse" />
                </div>
                <div className="flex-1">
                  <h4 className={`text-[10px] font-black uppercase tracking-[0.1em] mb-0.5 ${
                    analysis.urgency === 'High' ? 'text-orange-700 dark:text-orange-400' : 
                    analysis.urgency === 'Medium' ? 'text-blue-700 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
                  }`}>Prioritas Penanganan</h4>
                  <div className="flex items-center gap-2">
                    <span className="text-xl font-logo tracking-wide text-foreground">
                      {analysis.urgency === 'High' ? 'Kritis' : 
                       analysis.urgency === 'Medium' ? 'Moderat' : 'Normal'}
                    </span>
                    <Badge variant="outline" className={`h-5 px-2 text-[8px] font-bold ${
                      analysis.urgency === 'High' ? 'border-orange-200 dark:border-orange-800 text-orange-700 dark:text-orange-400' : 
                      analysis.urgency === 'Medium' ? 'border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-400' : 'border-border text-muted-foreground'
                    }`}>TINGKAT {analysis.urgency.toUpperCase()}</Badge>
                  </div>
                </div>
              </div>

              {/* Description Card */}
              <div className="bg-background p-4 rounded-2xl border border-border shadow-sm">
                <div className="flex items-center gap-2 mb-2">
                  <Activity className="w-3.5 h-3.5 text-blue-500" />
                  <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Deskripsi Objektif</span>
                </div>
                <p className="text-sm leading-relaxed text-foreground font-medium italic">
                  "{analysis.formalDescription}"
                </p>
              </div>

              {/* Action Card */}
              <div className="bg-foreground p-4 rounded-2xl shadow-xl dark:shadow-none relative overflow-hidden group">
                <div className="absolute top-[-10px] right-[-10px] opacity-10 group-hover:opacity-20 transition-opacity">
                  <Zap className="w-20 h-20 text-yellow-400 fill-yellow-400" />
                </div>
                <div className="flex items-center gap-2 mb-2 relative z-10">
                  <Lightbulb className="w-3.5 h-3.5 text-yellow-400" />
                  <span className="text-[10px] font-bold text-background uppercase tracking-widest opacity-60">Langkah Rekomendasi</span>
                </div>
                <p className="text-sm font-semibold text-background leading-snug relative z-10 pl-1 border-l-2 border-blue-500">
                  {analysis.recommendedAction}
                </p>
              </div>
            </div>
          )}

          <DialogFooter className="flex flex-row gap-3 mt-6">
            <Button 
              variant="outline" 
              className="flex-1 rounded-xl h-12 bg-secondary text-muted-foreground border-none font-bold text-[10px] uppercase" 
              onClick={() => setIsConfirming(false)}
            >
              Revisi
            </Button>
            <Button 
              className="flex-[2] rounded-xl h-12 bg-blue-600 hover:bg-blue-700 text-white font-bold text-[10px] uppercase tracking-wider" 
              disabled={isProcessing} 
              onClick={submitFinalReport}
            >
              {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : "Konfirmasi Laporan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
