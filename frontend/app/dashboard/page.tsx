'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { getCurrentUser, signOut } from 'aws-amplify/auth';
import { listAnalyses, type Analysis } from '@/lib/api';
import { ScoreRing } from '@/components/ScoreRing';

export default function DashboardPage() {
  const router = useRouter();
  const [analyses, setAnalyses] = useState<Analysis[]>([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');

  useEffect(() => {
    getCurrentUser()
      .then(user => {
        setEmail(user.signInDetails?.loginId ?? '');
        return listAnalyses();
      })
      .then(res => setAnalyses(res.analyses))
      .catch(() => router.replace('/login'))
      .finally(() => setLoading(false));
  }, [router]);

  const handleSignOut = async () => {
    await signOut();
    router.replace('/login');
  };

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Nav */}
      <nav className="bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between">
        <Link href="/" className="text-xl font-bold text-brand-600">ResumeAI</Link>
        <div className="flex items-center gap-4">
          <span className="text-sm text-gray-500">{email}</span>
          <button
            onClick={handleSignOut}
            className="text-sm text-gray-500 hover:text-gray-900 transition-colors"
          >
            Sign out
          </button>
        </div>
      </nav>

      <main className="max-w-4xl mx-auto px-6 py-10">
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">My Analyses</h1>
            <p className="text-gray-500 mt-1">All your resume scans, newest first</p>
          </div>
          <Link
            href="/dashboard/upload"
            className="bg-brand-600 text-white px-5 py-2.5 rounded-xl text-sm font-semibold hover:bg-brand-700 transition-colors"
          >
            + Upload Resume
          </Link>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-4">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="bg-white rounded-2xl p-6 animate-pulse h-24" />
            ))}
          </div>
        ) : analyses.length === 0 ? (
          <div className="text-center py-20">
            <div className="text-5xl mb-4">📄</div>
            <h2 className="text-xl font-semibold text-gray-700 mb-2">No analyses yet</h2>
            <p className="text-gray-400 mb-8">Upload your first resume to get started</p>
            <Link
              href="/dashboard/upload"
              className="bg-brand-600 text-white px-6 py-3 rounded-xl font-semibold hover:bg-brand-700 transition-colors"
            >
              Upload Resume
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {analyses.map(a => (
              <AnalysisCard key={a.analysisId} analysis={a} />
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

function AnalysisCard({ analysis }: { analysis: Analysis }) {
  const router = useRouter();
  const date = new Date(analysis.createdAt).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric',
  });

  const statusColors = {
    pending: 'bg-yellow-50 text-yellow-700',
    processing: 'bg-blue-50 text-blue-700',
    completed: 'bg-green-50 text-green-700',
    failed: 'bg-red-50 text-red-700',
  };

  return (
    <button
      onClick={() => router.push(`/dashboard/results/${analysis.analysisId}`)}
      className="bg-white rounded-2xl p-6 border border-gray-100 hover:border-brand-200 hover:shadow-md transition-all text-left flex items-center gap-6 w-full"
    >
      {analysis.status === 'completed' && analysis.score != null ? (
        <ScoreRing score={analysis.score} size={56} strokeWidth={5} />
      ) : (
        <div className="w-14 h-14 rounded-full bg-gray-100 flex items-center justify-center text-gray-400 text-xl">
          {analysis.status === 'processing' ? '⏳' : analysis.status === 'failed' ? '❌' : '🕐'}
        </div>
      )}

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1">
          <span className="font-semibold text-gray-900 truncate">{analysis.fileName}</span>
          <span className={`text-xs font-medium px-2 py-0.5 rounded-full capitalize ${statusColors[analysis.status]}`}>
            {analysis.status}
          </span>
        </div>
        <p className="text-sm text-gray-400">{date}</p>
        {analysis.skills && (
          <div className="flex gap-1.5 mt-2 flex-wrap">
            {analysis.skills.slice(0, 5).map(s => (
              <span key={s} className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full">{s}</span>
            ))}
            {analysis.skills.length > 5 && (
              <span className="text-xs text-gray-400">+{analysis.skills.length - 5} more</span>
            )}
          </div>
        )}
      </div>

      <span className="text-gray-300 text-xl">›</span>
    </button>
  );
}
