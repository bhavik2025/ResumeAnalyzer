'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { getAnalysis, pollAnalysis, type Analysis } from '@/lib/api';
import { ScoreRing } from '@/components/ScoreRing';

export default function ResultsPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;

    getAnalysis(id)
      .then(initial => {
        if (cancelled) return;
        setAnalysis(initial);
        if (initial.status !== 'completed' && initial.status !== 'failed') {
          return pollAnalysis(id, a => {
            if (!cancelled) setAnalysis(a);
          });
        }
      })
      .catch(err => {
        if (!cancelled) setError(err.message);
      });

    return () => { cancelled = true; };
  }, [id]);

  if (error) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <div className="text-4xl mb-4">⚠️</div>
          <p className="text-red-600 font-medium">{error}</p>
          <Link href="/dashboard" className="mt-4 inline-block text-brand-600 hover:underline">← Back to dashboard</Link>
        </div>
      </div>
    );
  }

  if (!analysis || analysis.status === 'pending' || analysis.status === 'processing') {
    return <ProcessingScreen status={analysis?.status} />;
  }

  if (analysis.status === 'failed') {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <div className="text-4xl mb-4">❌</div>
          <h2 className="text-xl font-bold text-gray-900 mb-2">Analysis failed</h2>
          <p className="text-gray-500 mb-6">We couldn't read this PDF. Try a text-based PDF (not a scanned image).</p>
          <Link href="/dashboard/upload" className="bg-brand-600 text-white px-6 py-3 rounded-xl font-semibold hover:bg-brand-700">
            Try another file
          </Link>
        </div>
      </div>
    );
  }

  return <ResultsView analysis={analysis} />;
}

function ProcessingScreen({ status }: { status?: string }) {
  const steps = [
    { label: 'File uploaded to S3', done: true },
    { label: 'Extracting text with Textract', done: status === 'processing' || status === 'completed' },
    { label: 'Analyzing with Claude AI', done: status === 'completed' },
    { label: 'Saving results', done: status === 'completed' },
  ];

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <nav className="bg-white border-b border-gray-200 px-6 py-4">
        <Link href="/dashboard" className="text-brand-600 font-bold text-xl">ResumeAI</Link>
      </nav>
      <div className="flex-1 flex items-center justify-center px-6">
        <div className="text-center max-w-sm">
          <div className="relative w-20 h-20 mx-auto mb-8">
            <div className="w-20 h-20 border-4 border-brand-100 rounded-full" />
            <div className="absolute inset-0 w-20 h-20 border-4 border-brand-600 border-t-transparent rounded-full animate-spin" />
          </div>
          <h2 className="text-xl font-bold text-gray-900 mb-2">Analyzing your resume…</h2>
          <p className="text-gray-500 text-sm mb-8">This takes 15–30 seconds</p>

          <div className="space-y-3 text-left">
            {steps.map(step => (
              <div key={step.label} className="flex items-center gap-3">
                <div className={`w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 text-xs
                  ${step.done ? 'bg-green-500 text-white' : 'bg-gray-200 text-gray-400'}`}>
                  {step.done ? '✓' : '·'}
                </div>
                <span className={`text-sm ${step.done ? 'text-gray-900' : 'text-gray-400'}`}>
                  {step.label}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function ResultsView({ analysis }: { analysis: Analysis }) {
  const score = analysis.score ?? 0;
  const levelColors = { junior: 'text-orange-600 bg-orange-50', mid: 'text-blue-600 bg-blue-50', senior: 'text-green-600 bg-green-50' };
  const levelColor = levelColors[analysis.level ?? 'mid'];

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between">
        <Link href="/" className="text-xl font-bold text-brand-600">ResumeAI</Link>
        <Link href="/dashboard" className="text-sm text-gray-500 hover:text-gray-900">← All analyses</Link>
      </nav>

      <main className="max-w-3xl mx-auto px-6 py-10 space-y-6">
        <div className="text-sm text-gray-400">{analysis.fileName}</div>

        {/* Score card */}
        <div className="bg-white rounded-2xl p-8 border border-gray-100 flex items-center gap-8">
          <ScoreRing score={score} size={100} strokeWidth={8} />
          <div>
            <div className="flex items-center gap-2 mb-2">
              <h1 className="text-2xl font-bold text-gray-900">Resume Score</h1>
              <span className={`text-xs font-semibold px-2.5 py-1 rounded-full capitalize ${levelColor}`}>
                {analysis.level}
              </span>
            </div>
            <p className="text-gray-600 leading-relaxed">{analysis.summary}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Skills */}
          <div className="bg-white rounded-2xl p-6 border border-gray-100">
            <h2 className="font-bold text-gray-900 mb-4 flex items-center gap-2">
              <span>✅</span> Skills Detected
            </h2>
            <div className="flex flex-wrap gap-2">
              {(analysis.skills ?? []).map(s => (
                <span key={s} className="bg-green-50 text-green-700 text-sm font-medium px-3 py-1 rounded-full">
                  {s}
                </span>
              ))}
            </div>
          </div>

          {/* Gaps */}
          <div className="bg-white rounded-2xl p-6 border border-gray-100">
            <h2 className="font-bold text-gray-900 mb-4 flex items-center gap-2">
              <span>⚡</span> Skill Gaps
            </h2>
            <div className="flex flex-wrap gap-2">
              {(analysis.gaps ?? []).map(s => (
                <span key={s} className="bg-orange-50 text-orange-700 text-sm font-medium px-3 py-1 rounded-full">
                  {s}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Strengths */}
        <div className="bg-white rounded-2xl p-6 border border-gray-100">
          <h2 className="font-bold text-gray-900 mb-4 flex items-center gap-2">
            <span>💪</span> Strengths
          </h2>
          <ul className="space-y-2">
            {(analysis.strengths ?? []).map((s, i) => (
              <li key={i} className="flex items-start gap-3 text-sm text-gray-700">
                <span className="w-5 h-5 bg-green-100 text-green-600 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 text-xs font-bold">
                  {i + 1}
                </span>
                {s}
              </li>
            ))}
          </ul>
        </div>

        {/* Improvements */}
        <div className="bg-white rounded-2xl p-6 border border-gray-100">
          <h2 className="font-bold text-gray-900 mb-4 flex items-center gap-2">
            <span>🔧</span> How to Improve
          </h2>
          <ul className="space-y-2">
            {(analysis.improvements ?? []).map((s, i) => (
              <li key={i} className="flex items-start gap-3 text-sm text-gray-700">
                <span className="w-5 h-5 bg-brand-100 text-brand-600 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 text-xs font-bold">
                  {i + 1}
                </span>
                {s}
              </li>
            ))}
          </ul>
        </div>

        <div className="flex gap-4 justify-center pt-4">
          <Link
            href="/dashboard/upload"
            className="bg-brand-600 text-white px-6 py-3 rounded-xl font-semibold hover:bg-brand-700 transition-colors"
          >
            Analyze Another Resume
          </Link>
          <Link
            href="/dashboard"
            className="bg-white text-gray-700 px-6 py-3 rounded-xl font-semibold border border-gray-200 hover:bg-gray-50 transition-colors"
          >
            Back to Dashboard
          </Link>
        </div>
      </main>
    </div>
  );
}
