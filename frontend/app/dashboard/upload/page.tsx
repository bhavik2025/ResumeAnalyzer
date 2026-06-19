'use client';

import { useState, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { getUploadUrl, uploadFileToS3 } from '@/lib/api';

type UploadState = 'idle' | 'uploading' | 'processing' | 'done' | 'error';

export default function UploadPage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<UploadState>('idle');
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  const onFileSelect = (selected: File) => {
    if (selected.type !== 'application/pdf') {
      setErrorMsg('Please upload a PDF file.');
      return;
    }
    if (selected.size > 10 * 1024 * 1024) {
      setErrorMsg('File must be under 10 MB.');
      return;
    }
    setErrorMsg('');
    setFile(selected);
  };

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const dropped = e.dataTransfer.files[0];
    if (dropped) onFileSelect(dropped);
  }, []);

  const handleUpload = async () => {
    if (!file) return;
    setState('uploading');
    setProgress(10);

    try {
      // Get pre-signed URL
      const { uploadUrl, analysisId } = await getUploadUrl(file.name);
      setProgress(30);

      // Upload directly to S3
      setState('uploading');
      await uploadFileToS3(uploadUrl, file);
      setProgress(70);

      // S3 event trigger fires — navigate to results page which polls
      setState('processing');
      setProgress(100);

      // Small delay then redirect to results
      await new Promise(r => setTimeout(r, 800));
      router.push(`/dashboard/results/${analysisId}`);
    } catch (err) {
      console.error('Upload failed:', err);
      setErrorMsg(err instanceof Error ? err.message : 'Upload failed. Please try again.');
      setState('error');
      setProgress(0);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="bg-white border-b border-gray-200 px-6 py-4 flex items-center gap-4">
        <Link href="/dashboard" className="text-gray-400 hover:text-gray-600 text-sm">← Dashboard</Link>
        <span className="text-gray-200">/</span>
        <span className="text-sm font-medium text-gray-900">Upload Resume</span>
      </nav>

      <main className="max-w-2xl mx-auto px-6 py-12">
        <h1 className="text-2xl font-bold text-gray-900 mb-2">Upload your resume</h1>
        <p className="text-gray-500 mb-8">PDF only · Max 10 MB · Analysis takes 15–30 seconds</p>

        {/* Drop zone */}
        <div
          onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`border-2 border-dashed rounded-2xl p-12 text-center cursor-pointer transition-all
            ${isDragging ? 'border-brand-500 bg-brand-50' : 'border-gray-200 bg-white hover:border-brand-300 hover:bg-gray-50'}
            ${file ? 'border-green-300 bg-green-50' : ''}
          `}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,application/pdf"
            className="hidden"
            onChange={e => { if (e.target.files?.[0]) onFileSelect(e.target.files[0]); }}
          />

          {file ? (
            <div>
              <div className="text-4xl mb-3">📄</div>
              <p className="font-semibold text-gray-900">{file.name}</p>
              <p className="text-sm text-gray-400 mt-1">{(file.size / 1024).toFixed(0)} KB</p>
              <button
                onClick={e => { e.stopPropagation(); setFile(null); setState('idle'); }}
                className="mt-3 text-sm text-red-400 hover:text-red-600 underline"
              >
                Remove
              </button>
            </div>
          ) : (
            <div>
              <div className="text-4xl mb-3">☁️</div>
              <p className="font-semibold text-gray-700">Drag and drop your resume here</p>
              <p className="text-sm text-gray-400 mt-1">or click to browse</p>
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="mt-4 bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-xl">
            {errorMsg}
          </div>
        )}

        {/* Progress bar */}
        {(state === 'uploading' || state === 'processing') && (
          <div className="mt-6">
            <div className="flex justify-between text-sm text-gray-500 mb-2">
              <span>{state === 'uploading' ? 'Uploading to S3…' : 'Starting analysis…'}</span>
              <span>{progress}%</span>
            </div>
            <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-brand-600 rounded-full transition-all duration-500"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}

        {/* Submit */}
        <button
          onClick={handleUpload}
          disabled={!file || state === 'uploading' || state === 'processing'}
          className="mt-6 w-full bg-brand-600 text-white py-3.5 rounded-xl font-semibold text-base
            hover:bg-brand-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {state === 'uploading' ? 'Uploading…' :
           state === 'processing' ? 'Starting analysis…' :
           'Analyze Resume'}
        </button>

        <p className="mt-4 text-xs text-center text-gray-400">
          Your resume is stored securely on AWS S3 and auto-deleted after 30 days.
        </p>
      </main>
    </div>
  );
}
