# AI-Powered Resume Analyzer

Upload a PDF resume → AWS extracts and analyzes it → get a score, skill gaps, and improvement tips in under 30 seconds.

**Stack:** Next.js 14 · AWS CDK · Lambda · S3 · Textract · Bedrock (Claude Haiku) · DynamoDB · Cognito · API Gateway · SES

---

## Architecture

```
Browser
  │
  ├─ POST /upload-url ──► Lambda: generateUploadUrl ──► Pre-signed S3 URL
  │
  ├─ PUT (pre-signed URL) ──────────────────────────────► S3 Bucket
  │                                                            │
  │                                                      S3 PUT event
  │                                                            ▼
  │                                               Lambda: analyzeResume
  │                                                   ├─ Textract (OCR)
  │                                                   ├─ Bedrock / Claude Haiku
  │                                                   ├─ DynamoDB (save result)
  │                                                   └─ SES (email report)
  │
  ├─ GET /analyses ─────► Lambda: listAnalyses ──────► DynamoDB
  └─ GET /analyses/{id} ► Lambda: getAnalysis ───────► DynamoDB
```

---

## Prerequisites

- Node.js 20+
- AWS CLI configured (`aws configure`)
- AWS CDK installed (`npm install -g aws-cdk`)
- AWS account with Bedrock access enabled for `anthropic.claude-haiku-20240307-v1:0`

---

## Deploy in 4 steps

### 1. Enable Bedrock model access

In the AWS Console: **Bedrock → Model access → Request access → Claude Haiku**. Takes ~30 seconds. Do this before deploying or the analyze Lambda will fail.

### 2. Verify your SES email

```bash
# Replace with your email
aws ses verify-email-identity --email-address you@example.com --region us-east-1
```

Check your inbox and click the verification link.

### 3. Deploy AWS infrastructure

```bash
cd infra
npm install
SES_FROM_EMAIL=you@example.com APP_URL=https://your-app.vercel.app cdk deploy
```

CDK will print outputs like:
```
ResumeAnalyzerStack.UserPoolId = us-east-1_XXXXXXXXX
ResumeAnalyzerStack.UserPoolClientId = xxxxxxxxxxxxxxxxxxxxxxxx
ResumeAnalyzerStack.ApiUrl = https://xxxxxxx.execute-api.us-east-1.amazonaws.com/prod/
```

### 4. Run the frontend

```bash
cd frontend
npm install

# Create env file from the CDK outputs
cp .env.local.example .env.local
# Fill in the three values from step 3

npm run dev
```

Open http://localhost:3000.

---

## Deploy frontend to Vercel

```bash
cd frontend
npx vercel --prod
```

Set the three env vars in the Vercel dashboard (Project → Settings → Environment Variables), then redeploy.

Update `APP_URL` in the infra deploy command to your Vercel URL and run `cdk deploy` again so email links point to the right place.

---

## Project structure

```
resume-analyzer/
├── infra/                          # AWS CDK stack (TypeScript)
│   ├── bin/app.ts                  # CDK entry point
│   └── lib/resume-analyzer-stack.ts # All AWS resources defined here
│
├── lambdas/
│   ├── generate-upload-url/        # Returns pre-signed S3 PUT URL
│   ├── analyze-resume/             # S3 trigger → Textract → Bedrock → DynamoDB → SES
│   ├── get-analysis/               # GET single analysis by ID
│   └── list-analyses/              # GET all analyses for user
│
└── frontend/                       # Next.js 14 app
    ├── app/
    │   ├── page.tsx                # Landing page
    │   ├── (auth)/login/page.tsx   # Amplify Authenticator
    │   └── dashboard/
    │       ├── page.tsx            # Analysis history
    │       ├── upload/page.tsx     # File upload UI
    │       └── results/[id]/       # Polling + results display
    ├── components/
    │   ├── AmplifyProvider.tsx     # Amplify config wrapper
    │   └── ScoreRing.tsx           # Animated SVG score ring
    └── lib/
        ├── amplify.ts              # Amplify configuration
        └── api.ts                  # API Gateway client + polling logic
```

---

## AWS Free Tier usage

| Service | What you use | Free tier limit |
|---|---|---|
| Lambda | 4 functions, low traffic | 1M req/month forever |
| S3 | Resume storage (auto-deleted after 30 days) | 5GB / 12 months |
| API Gateway | REST API | 1M calls/month / 12 months |
| DynamoDB | Analysis results | 25GB + 25 RCU/WCU forever |
| Cognito | User auth | 50,000 MAU forever |
| Textract | PDF OCR | 1,000 pages/month / 12 months |
| Bedrock (Haiku) | AI analysis | Pay per token (~$0.001/analysis) |
| SES | Email reports | 62,000/month forever |

**Expected cost for a portfolio project: ~$0–2 total.**

---

## Tear down

```bash
cd infra
cdk destroy
```

This deletes all AWS resources. The S3 bucket and DynamoDB table are set to `RemovalPolicy.DESTROY` so they'll be deleted too.
