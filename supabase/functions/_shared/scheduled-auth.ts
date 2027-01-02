// Authorizes calls to scheduled payroll handlers.
// Accepted callers: the managed scheduler credential (authenticateCronRequest)
// or the service role (internal function-to-function calls).
// A body of {"auth_check": true} from an authorized caller returns 200 without
// running the handler, so authentication can be verified without payroll work.
import { authenticateCronRequest } from './cron-auth.ts'

export const SCHEDULED_AUTH_VERSION = 'managed-1'

type LegacyVerifier = (bearer: string) => Promise<boolean>

export async function authorizeScheduledRequest(
  req: Request,
  name: string,
  baseHeaders: Record<string, string>,
  legacyVerify?: LegacyVerifier,
): Promise<Response | null> {
  const headers = {
    ...baseHeaders,
    'Content-Type': 'application/json',
    'x-scheduled-auth': SCHEDULED_AUTH_VERSION,
  }
  const serviceRole = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  const authHeader = req.headers.get('Authorization') ?? ''
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : ''

  let via: 'service_role' | 'managed' | 'legacy' | null = null
  if (serviceRole && bearer === serviceRole) via = 'service_role'
  else if (bearer && authenticateCronRequest(req) === null) via = 'managed'
  else if (bearer && legacyVerify && (await legacyVerify(bearer))) via = 'legacy'

  if (!via) {
    console.warn(`[${name}] 401 — caller is not the managed scheduler`)
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers })
  }

  let authCheck = false
  try {
    const body = await req.clone().json()
    authCheck = body?.auth_check === true
  } catch {
    authCheck = false
  }
  if (authCheck) {
    console.log(`[${name}] auth_check ok via ${via}; handler not executed`)
    return new Response(JSON.stringify({ ok: true, auth_check: true, via }), { status: 200, headers })
  }
  console.log(`[${name}] authorized via ${via}`)
  return null
}
