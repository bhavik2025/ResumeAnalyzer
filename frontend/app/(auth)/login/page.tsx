'use client';

import { Authenticator } from '@aws-amplify/ui-react';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { getCurrentUser } from 'aws-amplify/auth';
import Link from 'next/link';

export default function LoginPage() {
  const router = useRouter();

  useEffect(() => {
    // Redirect already-logged-in users
    getCurrentUser()
      .then(() => router.replace('/dashboard'))
      .catch(() => {/* not logged in, show auth UI */});
  }, [router]);

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <nav className="bg-white border-b border-gray-200 px-6 py-4">
        <Link href="/" className="text-xl font-bold text-brand-600">ResumeAI</Link>
      </nav>
      <div className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md">
          <h1 className="text-2xl font-bold text-gray-900 text-center mb-2">Welcome back</h1>
          <p className="text-gray-500 text-center mb-8">Sign in to analyze your resume</p>
          <Authenticator
            loginMechanisms={['email']}
            signUpAttributes={['email']}
          >
            {({ user }) => {
              if (user) router.replace('/dashboard');
              return <div />;
            }}
          </Authenticator>
        </div>
      </div>
    </div>
  );
}
