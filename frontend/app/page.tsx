import Link from 'next/link';

export default function LandingPage() {
  return (
    <main className="min-h-screen flex flex-col">
      {/* Nav */}
      <nav className="bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between">
        <span className="text-xl font-bold text-brand-600">ResumeAI</span>
        <Link
          href="/login"
          className="bg-brand-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-brand-700 transition-colors"
        >
          Get Started
        </Link>
      </nav>

      {/* Hero */}
      <section className="flex-1 flex flex-col items-center justify-center px-6 py-24 text-center">
        <div className="inline-flex items-center gap-2 bg-brand-50 text-brand-600 text-sm font-medium px-4 py-1.5 rounded-full mb-6">
          <span className="w-2 h-2 bg-brand-600 rounded-full animate-pulse" />
          Powered by AWS Textract &amp; Claude AI
        </div>

        <h1 className="text-5xl font-extrabold text-gray-900 max-w-2xl leading-tight">
          Know exactly how your resume stacks up
        </h1>

        <p className="mt-6 text-xl text-gray-500 max-w-xl">
          Upload your PDF and get an instant score, skill gap analysis, and
          tailored improvement tips — in under 30 seconds.
        </p>

        <div className="mt-10 flex gap-4">
          <Link
            href="/login"
            className="bg-brand-600 text-white px-8 py-3 rounded-xl text-base font-semibold hover:bg-brand-700 transition-colors shadow-lg shadow-brand-100"
          >
            Analyze My Resume →
          </Link>
          <a
            href="https://github.com"
            className="bg-white text-gray-700 px-8 py-3 rounded-xl text-base font-semibold border border-gray-200 hover:bg-gray-50 transition-colors"
          >
            View on GitHub
          </a>
        </div>
      </section>

      {/* Feature cards */}
      <section className="bg-white border-t border-gray-100 px-6 py-20">
        <div className="max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-8">
          {features.map(f => (
            <div key={f.title} className="p-6 rounded-2xl bg-gray-50 border border-gray-100">
              <div className="text-3xl mb-4">{f.icon}</div>
              <h3 className="font-bold text-gray-900 mb-2">{f.title}</h3>
              <p className="text-gray-500 text-sm leading-relaxed">{f.description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* AWS services badge row */}
      <section className="bg-gray-50 border-t border-gray-100 px-6 py-10 text-center">
        <p className="text-xs uppercase tracking-widest text-gray-400 font-semibold mb-4">Built on AWS</p>
        <div className="flex flex-wrap justify-center gap-3">
          {['S3', 'Lambda', 'API Gateway', 'Textract', 'DynamoDB', 'Cognito', 'SES', 'Bedrock'].map(s => (
            <span key={s} className="bg-white border border-gray-200 text-gray-600 text-xs font-medium px-3 py-1.5 rounded-full">
              {s}
            </span>
          ))}
        </div>
      </section>
    </main>
  );
}

const features = [
  {
    icon: '🎯',
    title: 'Instant Score',
    description: 'Get a 0–100 score based on skills, experience presentation, and completeness. Know where you stand in seconds.',
  },
  {
    icon: '🔍',
    title: 'Skill Gap Analysis',
    description: 'See which in-demand skills are missing from your resume for full-stack and backend engineering roles.',
  },
  {
    icon: '✉️',
    title: 'Email Report',
    description: 'Receive a detailed breakdown in your inbox so you can reference your improvement plan anytime.',
  },
];
