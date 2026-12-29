import React, { Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { ThemeProvider } from '@/components/ThemeProvider';
import { Navbar } from '@/components/nav/Navbar';
import LibraryPage from '@/app/page';
import LibraryFeedPage from '@/app/library/page';
import ReaderPage from '@/app/read/[passageId]/page';
import ReviewPage from '@/app/review/page';
import WordBankPage from '@/app/words/page';
import SettingsPage from '@/app/settings/page';
import AboutPage from '@/app/about/page';

export default function App() {
  return (
    <ThemeProvider>
      <Suspense fallback={null}>
        <Navbar />
      </Suspense>
      <main className="flex-1 pb-16 sm:pb-0">
        <Suspense fallback={<div className="p-8 text-center text-xs text-[var(--ink-muted)]">Loading...</div>}>
          <Routes>
            <Route path="/" element={<LibraryPage />} />
            <Route path="/library" element={<LibraryFeedPage />} />
            <Route path="/read/:passageId" element={<ReaderPage />} />
            <Route path="/review" element={<ReviewPage />} />
            <Route path="/words" element={<WordBankPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </main>
    </ThemeProvider>
  );
}
