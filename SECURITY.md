# Security policy

If you find a vulnerability in JuowMusic, please **do not open a public issue**.
Report it privately (GitHub → Security → "Report a vulnerability", or by email to the
maintainer) with steps to reproduce. You'll get an answer within a few days.

## Secrets
Real secrets (`FIREBASE_SERVICE_ACCOUNT_KEY`, `BLOB_READ_WRITE_TOKEN`) live only in Vercel
environment variables. The Firebase web config and the EmailJS public key in `src/` are public by design;
they are protected by Firestore rules, Firebase App Check / API-key restrictions and the EmailJS domain allow-list.
