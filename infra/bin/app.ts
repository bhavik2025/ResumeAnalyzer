#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { ResumeAnalyzerStack } from '../lib/resume-analyzer-stack';

const app = new cdk.App();

new ResumeAnalyzerStack(app, 'ResumeAnalyzerStack', {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION ?? 'us-east-1',
  },
  description: 'AI-Powered Resume Analyzer — S3, Lambda, Textract, Bedrock, DynamoDB, Cognito',
});
