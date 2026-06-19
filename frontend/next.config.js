/** @type {import('next').NextConfig} */
const nextConfig = {
  // Required for AWS Amplify on Next.js 14
  transpilePackages: ['@aws-amplify/ui-react', 'aws-amplify'],
};

module.exports = nextConfig;
