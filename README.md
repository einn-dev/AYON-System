# AYON: Web-Based Integrated Research Services Management System

AYON is a web system for the **Mamitua Saber Institute of Research and Creation (MSIRC)** of Mindanao State University – Main Campus, Marawi City.

It puts the institute's research services in one place. Researchers submit proposals online. Their college and the MSIRC offices endorse, validate and approve them with electronic signatures. Everyone can follow where each proposal is at every step.

> Capstone project, Bachelor of Science in Information Technology, MSU – Main Campus
> Developed by **Norhidaya Tocalo** and **Zainab Pumbaya**

---

## Contents

- [What AYON does](#what-ayon-does)
- [Who uses it](#who-uses-it)
- [The MSIRC forms in AYON](#the-msirc-forms-in-ayon)
- [How a proposal moves](#how-a-proposal-moves)
- [Rules AYON checks](#rules-ayon-checks)
- [Built with](#built-with)
- [Project folders](#project-folders)
- [Running it on your computer](#running-it-on-your-computer)
- [Settings (environment variables)](#settings-environment-variables)
- [Deployment](#deployment)
- [Security notes](#security-notes)

---

## What AYON does

**For researchers**
- **My Research**: submit Research Spotlight and Internally Funded research
- **External Research**: upload externally funded research for the record
- **Terminal Reports**: submit Form No. 007 for approved Internally Funded Research
- **Grants and Incentives**: apply for a Travel Subsidy, an Oral Presentation incentive or a Publication Incentive, with its own Submit button
- The **MSIRC forms are filled in inside AYON**, each with its own fields and documents (see the table below)
- A grant for presenting a paper (Form 001) or a presentation incentive (Form 003) needs an **approved Research Spotlight** first
- Save any submission as a **draft** at any step and finish it later
- Follow every submission on a step-by-step tracker that shows who has it now
- Edit and resubmit a returned submission, including its form fields and documents
- Filter each list by status, type and year, and sort it; browse the Research Repository

**For the college and the MSIRC offices**
- Endorse, validate, approve or return proposals, each with a remarks field (optional to endorse, required to return or reject)
- See the whole filled-in form, and **tick each office's own part of the form** (its checklist, recommendation or incentive amount) before signing
- **Electronic signatures**: a saved signature plus a confirmation tick box, placed on the proposal at each signing step
- Queues that show only what is waiting for each office
- **Proposal statistics** on each dashboard: per year or month, by type, by status, and by college or department
- Reports with filters, and a history of the reports each person generated

**For everyone**
- In-app notifications, with email notices for important steps; a notification panel on the bell
- **Live updates**: an open page refreshes itself within about 15 seconds when something new happens
- **One sign-in per browser tab**: several accounts can be open in different tabs; a new tab asks to sign in, and closing it signs out
- Works on phones: the menu slides in from the ☰ button
- **Global search** (Ctrl K) across proposals, research and pages, limited to what each role may see
- A **Help** page with a guide for each role, a status guide, FAQs and the MSIRC contact details
- Announcements from the administrator, shown as a banner

**For the administrator**
- Manage accounts: create users, assign roles, activate or deactivate accounts, reset passwords and verify emails
- Oversee all proposals, move a stuck proposal, and send reminders
- Manage the Research Repository and grants
- Post announcements
- Read the Audit Log and the Email Log

---

## Who uses it

| Role | What they do in AYON |
|---|---|
| Researcher | Submits research and grant or incentive applications, and follows their progress |
| College Chairperson | First college endorsement (department level) |
| College Research Coordinator | Second college endorsement |
| College Dean | Last college endorsement |
| MSIRC Special Assistant | Validates the proposal and forwards it to the MSIRC Director |
| MSIRC Director | Endorses it to VCRED, or approves it |
| VCRED | Grants the final approval |
| MSIRC Staff | Monitors proposals at MSIRC and the Repository (view only) |
| Administrator | Manages accounts, settings, announcements and logs |

---

## The MSIRC forms in AYON

| Researcher page | Choice | Form filled in inside AYON |
|---|---|---|
| My Research | Research Spotlight | Research Spotlight Entry (extended abstract guidelines, Certification and Endorsement) |
| My Research | Internally Funded Research | MSIRC Form No. 005, Research Proposal for Internal Funding (up to ₱50,000.00, 5 months) |
| External Research | Externally Funded Research | Title, abstract and documents |
| Grants and Incentives | Travel Subsidy | Form No. 001, Travel Grant for Research Dissemination, or Form No. 008, Travel Authority for Conference Attendance |
| Grants and Incentives | Oral Presentation | Form No. 003, International Presentation Cash Incentive |
| Grants and Incentives | Publication Incentive | Form No. 002, Journal Publication Incentive, or Form No. 004, Book and Book Chapter Publication Incentives |

| Terminal Reports | Terminal Report | Form No. 007, Terminal Report, for approved Internally Funded Research |

A Terminal Report goes to the College Dean, then the MSIRC Special Assistant, then the MSIRC Director, who accepts it. Once accepted, the research is marked Completed and the report is added to its Repository entry.

**The file in the Research Repository.** Every approved submission is added to the Repository as Private, with the file that holds the research itself:

| Submission | File in the Repository |
|---|---|
| Research Spotlight | Main Proposal Document |
| Form 005, Internally Funded Research | a PDF of the filled-in MSIRC Form 005 (same layout as the paper form), made by AYON when it is approved. Phone numbers, emails and the signature image are left out, because the entry can be made Public |
| Form 001, Travel Subsidy | Full Manuscript |
| Form 003, Oral Presentation | Presentation Article |
| Form 002, Publication Incentive | Published Article |
| Form 004, Publication Incentive | Copy of the Book or Chapter |
| Form 008, Travel Subsidy (no paper) | Request Letter |

When a Terminal Report is accepted, it replaces that file. The rules are in `server/utils/autoRepository.js`. Entries stored before this rule can be updated once with `node scripts/update-repository-files.js` (run in `server/`; add `--apply` to make the changes).

---

## How a proposal moves

```
Researcher submits
   │
   ▼
College endorsement:  College Chairperson  →  College Research Coordinator  →  College Dean
   │   (an office with no account yet is skipped automatically)
   ▼
MSIRC:  MSIRC Special Assistant (validate)  →  MSIRC Director (endorse)  →  VCRED (final approval)
   │
   ▼
Approved  /  Rejected
```

Research and grant or incentive applications follow the same route. Any office can **return** one to the researcher with a reason. The researcher edits it and resubmits, and it starts again from the college level.

| Status | Meaning |
|---|---|
| Draft | Saved by the researcher, not submitted yet (only the researcher sees it) |
| For College Endorsement | With the College Chairperson, College Research Coordinator or College Dean |
| For Validation | With the MSIRC Special Assistant |
| For MSIRC Director Review | With the MSIRC Director |
| For VCRED Approval | With VCRED |
| Returned for Revision | Sent back to the researcher to fix |
| Approved / Rejected | The final decision |

---

## Rules AYON checks

These are checked on the server, so they hold even if someone gets around the page.

**Submitting**
- Your **college and department** must be set in your Profile before you submit. They must come from the official MSU Main Campus list (17 colleges). The list is in `client/src/data/Colleges.js` and `server/utils/colleges.js`; keep the two the same.
- Each type needs its **required documents** (for example the Main Proposal Document) before it can be submitted or resubmitted. Drafts can be saved without them.
- Documents are PDF, DOC or DOCX, up to 10 MB each. A Terminal Report file can be up to 20 MB, and a profile picture up to 2 MB.
- Form 001 and Form 003 need an **approved Research Spotlight**, and **one Research Spotlight can have only one application per form**. If that application was returned, fix and resubmit it instead of starting a new one.
- On Forms 002, 003 and 004, the year or date it was **presented or published cannot be later than this year**.
- Names are up to 50 characters, and a contact number is 11 digits starting with 09.

**Reviewing**
- **Remarks** are optional when endorsing and required (at least 10 characters) when returning or rejecting.
- Only **VCRED** gives the final approval. The MSIRC Director endorses to VCRED, returns, or rejects.
- Approved and rejected are final. Only the Administrator can move them, and that is logged.

**Managing accounts**
- If the Administrator deactivates, demotes or moves the **last active endorser** for a college, department or office, AYON warns how many items would be left with nobody to act on them, and asks to save again to confirm.

**Role names** used everywhere in AYON: Researcher, College Chairperson, College Research Coordinator, College Dean, MSIRC Special Assistant, MSIRC Director, VCRED, MSIRC Staff, Administrator. The labels live in `server/utils/terms.js` and `client/src/utils/terms.js`.

---

## Built with

| Part | Technology |
|---|---|
| Front end | React (Create React App), React Router, React Icons |
| Back end | Node.js, Express |
| Database | Supabase (PostgreSQL) |
| File storage | Supabase Storage |
| Sign-in | JSON Web Tokens (JWT), bcrypt password hashing |
| File uploads | Multer (PDF, DOC and DOCX, up to 10 MB each) |
| Email | Brevo API (online), or Gmail through Nodemailer (local) |
| Hosting | Vercel (front end), Render (back end) |

---

## Project folders

```
AYON-System/
├── client/                 React front end (deployed to Vercel)
│   └── src/
│       ├── components/     Shared parts: layout, top bar, tracker, signatures, documents
│       ├── pages/          Sign-in, register, help, terms, privacy
│       │   └── dashboards/ One dashboard per role, plus admin pages
│       ├── data/           Help content, colleges list, legal text
│       ├── services/       API connection (authService.js) and the per-tab sign-in (tabLogin.js)
│       └── utils/          Status and role labels, the MSIRC form definitions (grantForms.js)
└── server/                 Express API (deployed to Render)
    ├── config/             Supabase connection
    ├── controllers/        What each request does
    ├── middleware/         Sign-in and role checks
    ├── routes/             API addresses (/api/...)
    ├── utils/              Endorsement chain, signatures, files, email, audit log,
    │                       and the MSIRC form definitions (grantForms.js, the same as the client's)
    └── server.js           Starts the API
```

---

## Running it on your computer

### What you need
- [Node.js](https://nodejs.org) 18 or newer
- A [Supabase](https://supabase.com) project, with a **Storage bucket** for uploaded files
- Git

### 1. Get the code

```bash
git clone https://github.com/einn-dev/AYON-System.git
cd AYON-System
```

### 2. Set up the database

In Supabase, open **SQL Editor** and run these files **in this order**:

1. `ayon_schema_postgres.sql` (the main tables)
2. `add_email_verification.sql`
3. `add_password_management.sql`
4. `add_session_revocation.sql`
5. `add_profile_picture.sql`
6. `add_audit_and_email_log.sql`
7. `add_resubmit.sql`
8. `add_college_endorsement.sql`
9. `add_report_filters.sql`
10. `add_signatures.sql`
11. `add_announcements.sql`
12. `add_proposal_files.sql`
13. `add_middle_name.sql`
14. `add_grant_types.sql` (Travel Subsidy and Oral Presentation as two types, and the Research Spotlight link)
15. `add_grant_forms.sql` (the MSIRC forms and each office's checklist)
16. `add_decision_details.sql` (decision date and rejection reason, faster lookups, one role per account)
17. `update_external_research.sql` (External Research: researchers and keywords, always private; moves old Externally Funded records out of My Research)
18. `add_researcher_signature.sql` (the Project Leader signs Form 005 under (15) Submitted by)
19. `fix_time_zones.sql` (dates and times saved with their time zone, so notifications show the right time)

Each file is safe to run more than once. For a demo, `demo_data.sql` can be run after these; keep it out of a public repository, because it holds the shared demo password.

### 3. Start the server

```bash
cd server
npm install
```

Create a file named `.env` inside `server/` (see [Settings](#settings-environment-variables)), then run:

```bash
node server.js
```

The API runs at `http://localhost:5000`. Opening it in a browser shows "AYON API is running."

### 4. Start the client

Open a second terminal:

```bash
cd client
npm install
npm start
```

The app opens at `http://localhost:3000`. It talks to the server address set in `client/src/services/authService.js`.

### 5. Sign in

The database setup creates one administrator account. Sign in with it, **change its password right away**, then create the other accounts from the Admin pages.

---

## Settings (environment variables)

Put these in `server/.env`. **Never commit this file.** It is already listed in `.gitignore`.

| Name | What it is |
|---|---|
| `PORT` | Port of the API (default `5000`) |
| `SUPABASE_URL` | Your Supabase project address |
| `SUPABASE_SERVICE_KEY` | Supabase service role key (server only, keep it secret) |
| `SUPABASE_BUCKET` | Name of the Storage bucket for uploaded files |
| `JWT_SECRET` | A long random text used to sign sign-in tokens |
| `JWT_EXPIRES_IN` | How long a sign-in lasts, for example `8h` |
| `FRONTEND_URL` | Address of the client, for example `https://your-app.vercel.app` (comma-separated if more than one) |
| `APP_URL` | Address used in links inside emails (defaults to the first `FRONTEND_URL`) |
| `BREVO_API_KEY` | Brevo key for sending email online (needed on Render) |
| `BREVO_SENDER_EMAIL` | The "from" address for Brevo emails |
| `BREVO_SENDER_NAME` | The "from" name, for example `AYON – MSIRC` |
| `EMAIL_USER` / `EMAIL_PASS` | Gmail address and app password, used only when `BREVO_API_KEY` is not set |

---

## Deployment

- **Server → Render:** a Web Service with root directory `server`, start command `node server.js`, and all the settings above added under *Environment*.
- **Client → Vercel:** root directory `client`. Vercel builds with `CI=true`, so a code warning stops the build. Fix every warning before you push.
- After a database change, run the new SQL file in Supabase **before** you deploy the server.

---

## Security notes

- Keep `.env` files and Supabase keys out of GitHub. If a key was ever pushed, regenerate it in Supabase.
- Turn on **Row Level Security** for the tables in Supabase. The server uses the service key, so the app keeps working.
- Change the default administrator password after the first sign-in.
- Uploaded files are checked by type (PDF, DOC, DOCX) and size on both the client and the server.
- Uploaded documents are kept in a private storage bucket. AYON gives a link that lasts 10 minutes, only to people allowed to see that record. Keep the bucket private in Supabase.

---

## Contact

**Mamitua Saber Institute of Research and Creation (MSIRC)**
MSIRC Building, 2nd Street, Mindanao State University – Main Campus, Marawi City
msirc@msumain.edu.ph · Monday to Friday, 8:00 AM to 5:00 PM