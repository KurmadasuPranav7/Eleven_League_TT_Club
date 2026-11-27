import { Database, ExternalLink } from 'lucide-react'

/**
 * Shown when Supabase environment variables are not configured yet.
 */
export function SetupRequired() {
  return (
    <section className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
      <div className="flex items-start gap-3">
        <div className="rounded-xl bg-orange-50 p-2.5 text-orange-600">
          <Database className="size-6" aria-hidden="true" />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Connect Supabase to launch Eleven Point League
          </h1>
          <p className="text-sm leading-relaxed text-slate-600">
            Your app is ready. Add your Supabase project credentials so players can sign up,
            record 11-point matches, and view live head-to-head leaderboards across devices.
          </p>
        </div>
      </div>

      <ol className="mt-6 space-y-4 text-sm text-slate-700">
        <li className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="font-semibold text-slate-900">1. Create a free Supabase project</p>
          <p className="mt-1 text-slate-600">
            Open{' '}
            <a
              href="https://supabase.com/dashboard"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-medium text-blue-700 underline"
            >
              Supabase Dashboard
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </a>{' '}
            and create a project.
          </p>
        </li>
        <li className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="font-semibold text-slate-900">2. Run the database schema</p>
          <p className="mt-1 text-slate-600">
            Copy the SQL from <code className="rounded bg-white px-1.5 py-0.5">supabase/schema.sql</code>{' '}
            and run it in <strong>SQL Editor</strong>. Then go to{' '}
            <strong>Authentication &rarr; Providers &rarr; Email</strong> and turn{' '}
            <strong>Confirm email</strong> OFF so players can sign up instantly with their
            telephone number and passcode.
          </p>
        </li>
        <li className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="font-semibold text-slate-900">3. Add .env.local and restart Vite</p>
          <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">
{`VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key`}
          </pre>
        </li>
      </ol>
    </section>
  )
}
