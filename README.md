# Solver Academy — Points & Performance Hub

A web app that replaces a shared Excel sheet for tracking member points in a student academy.
In the spreadsheet, a single typo in a name meant lost points or an unfair total. Here, points are
awarded by picking a member from a list, and access rules are enforced by the database.

## Features

- Points log with search and filters, approval states, cancel and restore
- All-time leaderboard and monthly top three, for members and for department heads
- Point rules, member management and per-member history
- Monthly reports and CSV export
- Invitation-only accounts: access request, admin approval, email invite, password reset
- Audit log of changes

## Roles

| Role | Scope |
| --- | --- |
| Member | Sees rankings and their own points |
| Manager | Awards points inside assigned departments, never to themself |
| Admin | Manages members, rules, points and access requests |
| Super Admin | Also grants admin access |

Founder is an organizational position: a Founder account can only award points to the
President and Vice President, and nobody can award points to a Founder.

## Security

- PostgreSQL Row Level Security on the application tables, so rules hold even if the UI is bypassed
- Public sign-up is meant to be disabled; accounts are created by invitation
- The service role key is used only in server routes
- Database tests run all migrations on a real Postgres engine

## Stack

Next.js 16 (App Router) · React 19 · TypeScript · Supabase (PostgreSQL, Auth) · Zod · Vercel

## Run locally

1. `npm install`
2. Create a Supabase project and apply the files in `supabase/migrations` in order.
3. Optional: run `supabase/seed.sql` for fictional demo data.
4. Copy `.env.example` to `.env.local` and fill in your project values.
5. In Supabase Auth, create your own user, then make it the first Super Admin:

   ```sql
   update public.profiles set role = 'admin', is_super_admin = true where email = 'you@example.com';
   ```

6. `npm run dev`

### Email templates

Invites and password resets go through `/auth/callback`. Set these links in the Supabase templates:

- Invite user: `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=invite&next=%2Fset-password`
- Reset password: `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=recovery&next=%2Freset-password`

## Checks

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

## About this repository

This is a public portfolio copy. It contains no production data, real member records or secrets.
