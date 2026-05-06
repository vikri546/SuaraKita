/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState, useRef } from 'react';
import ReportScreen from './components/ReportScreen';
import { Toaster } from './components/ui/sonner';
import { toast } from 'sonner';
import { auth, db } from './lib/firebase';
import { onAuthStateChanged, GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { collection, query, where, onSnapshot, orderBy } from 'firebase/firestore';
import { Button } from './components/ui/button';
import { LogIn, Moon, Sun } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

export default function App() {
  const [user, setUser] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      return (localStorage.getItem('theme') as 'light' | 'dark') || 'light';
    }
    return 'light';
  });

  useEffect(() => {
    const root = window.document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('theme', theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme(prev => prev === 'light' ? 'dark' : 'light');
  };
  const previousStatusesRef = useRef<Record<string, string>>({});

  const handleLogin = async () => {
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
    } catch (error: any) {
      console.error(error);
      toast.error("Gagal masuk dengan Google: " + error.message);
    }
  };

  useEffect(() => {
    // Request notification permission
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission();
    }

    const unsubAuth = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setLoading(false);
    });

    return () => unsubAuth();
  }, []);

  // Monitor report status changes
  useEffect(() => {
    if (!user) return;

    const q = query(
      collection(db, 'reports'),
      where('userId', '==', user.uid),
      orderBy('createdAt', 'desc')
    );

    const unsubSnap = onSnapshot(q, (snapshot) => {
      snapshot.docChanges().forEach((change) => {
        const data = change.doc.data();
        const reportId = change.doc.id;
        const newStatus = data.status;

        if (change.type === 'modified') {
          const oldStatus = previousStatusesRef.current[reportId];
          
          if (oldStatus && oldStatus !== newStatus) {
            const message = `Laporan Anda: "${data.aiDescription.substring(0, 50)}..." telah diubah statusnya menjadi ${newStatus}.`;
            
            // Push Notification
            if ('Notification' in window && Notification.permission === 'granted') {
              new Notification('Update SuaraKita', { body: message });
            }

            // In-app Toast
            toast.info('Status Laporan Berubah', {
              description: message,
              duration: 5000,
            });
          }
        }
        
        // Update ref with current status
        previousStatusesRef.current[reportId] = newStatus;
      });
    });

    return () => unsubSnap();
  }, [user]);

  if (loading) {
    return (
      <div className="h-screen w-full flex items-center justify-center bg-background italic text-muted-foreground">
        Memuat SuaraKita...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="h-screen w-full flex flex-col items-center justify-center bg-background p-8 relative overflow-hidden">
        {/* Theme Toggle in Login Screen */}
        <div className="absolute top-8 right-8">
          <ThemeToggle theme={theme} onToggle={toggleTheme} />
        </div>

        <div className="mb-8 text-center">
          <h1 className="text-5xl font-logo text-foreground italic mb-2">Suara<span className="text-blue-600">Kita</span></h1>
          <p className="text-muted-foreground font-medium tracking-tight">Satu laporan Anda, kemajuan untuk semua.</p>
        </div>
        <Button 
          size="lg" 
          onClick={handleLogin}
          className="w-full max-w-xs h-14 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold gap-3 shadow-lg dark:shadow-blue-900/20"
        >
          <LogIn className="w-5 h-5" />
          Mulai dengan Google
        </Button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background font-sans antialiased text-foreground">
      <div className="fixed top-8 right-8 z-50">
        <ThemeToggle theme={theme} onToggle={toggleTheme} />
      </div>
      <ReportScreen />
      <Toaster position="top-center" richColors theme={theme} />
    </div>
  );
}

function ThemeToggle({ theme, onToggle }: { theme: 'light' | 'dark', onToggle: () => void }) {
  return (
    <motion.button
      whileHover={{ scale: 1.05 }}
      whileTap={{ scale: 0.95 }}
      onClick={onToggle}
      className="p-3 rounded-2xl bg-secondary text-foreground shadow-sm border border-border flex items-center justify-center cursor-pointer"
    >
      <AnimatePresence mode="wait">
        {theme === 'light' ? (
          <motion.div
            key="sun"
            initial={{ scale: 0, rotate: -90 }}
            animate={{ scale: 1, rotate: 0 }}
            exit={{ scale: 0, rotate: 90 }}
            transition={{ duration: 0.2 }}
          >
            <Sun className="w-5 h-5 text-orange-500" />
          </motion.div>
        ) : (
          <motion.div
            key="moon"
            initial={{ scale: 0, rotate: 90 }}
            animate={{ scale: 1, rotate: 0 }}
            exit={{ scale: 0, rotate: -90 }}
            transition={{ duration: 0.2 }}
          >
            <Moon className="w-5 h-5 text-blue-400" />
          </motion.div>
        )}
      </AnimatePresence>
    </motion.button>
  );
}
