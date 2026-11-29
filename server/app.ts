import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import { createAuth, resolveBaseUrl } from '../core/auth/better-auth.js';
import { errorMiddleware } from './middleware/errors.js';
import { authMiddleware } from './middleware/auth.js';
import { authRoutes } from './routes/auth.js';
import { meRoutes } from './routes/me.js';
import { organizationRoutes } from './routes/organizations.js';
import { propertyRoutes } from './routes/properties.js';
import { propertyAccessRoutes } from './routes/property-access.js';
import { apiTokenRoutes } from './routes/api-tokens.js';
import { tenantRoutes } from './routes/tenants.js';
import { contractRoutes } from './routes/contracts.js';
import { contractTermsRoutes } from './routes/contract-terms.js';
import { contractUtilityRoutes } from './routes/contract-utilities.js';
import { propertyTariffRoutes } from './routes/property-tariffs.js';
import { paymentRoutes } from './routes/payments.js';
import { costStatementRoutes } from './routes/cost-statements.js';
import { reconciliationRoutes } from './routes/reconciliations.js';
import { rentReductionRoutes } from './routes/rent-reductions.js';
import { reminderRoutes } from './routes/reminders.js';
import { paymentBreakdownRoutes } from './routes/payment-breakdown.js';
import { bankRoutes, cronRoutes } from './routes/bank.js';
import { mcpRoutes } from './mcp/routes.js';
import { skillFileRoutes } from './routes/skill-files.js';
import { createGithubSkills } from './skills/github.js';
import { skillsConfigFromEnv } from './skills/config.js';
import type { SkillsPort } from '../core/skills/catalog.js';
import type { InProcessEnv } from './middleware/auth.js';
import type { DB } from '../core/db/client.js';
import type { Auth } from '../core/auth/better-auth.js';
import type { AuthContext } from '../core/auth/context.js';

export interface AppDeps {
  db: DB;
  /** Where the agent skills come from; GitHub (`SKILLS_*` env) unless a test injects its own. */
  skills?: SkillsPort;
}

export interface AppEnv {
  Variables: {
    auth: Auth;
    db: DB;
    auth_ctx: AuthContext;
  };
}

type HonoApp = Hono<AppEnv>;

export function buildApp(deps: AppDeps): HonoApp {
  const app = new Hono<AppEnv>();
  const auth = createAuth(deps.db);
  const skills = deps.skills ?? createGithubSkills(skillsConfigFromEnv());
  const baseURL = resolveBaseUrl();
  const secret = process.env.BETTER_AUTH_SECRET ?? '';

  app.onError(errorMiddleware);

  // Skill files are served under their own, stricter headers (a sandboxing CSP
  // in server/routes/skill-files.ts); secureHeaders would overwrite them.
  const secure = secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      // Vite injects inline styles; React/TanStack don't ship inline scripts at runtime
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      fontSrc: ["'self'", 'data:'],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'none'"],
      formAction: ["'self'"],
    },
    strictTransportSecurity: 'max-age=31536000; includeSubDomains',
    xFrameOptions: 'DENY',
    xContentTypeOptions: 'nosniff',
    referrerPolicy: 'strict-origin-when-cross-origin',
    permissionsPolicy: { camera: [], microphone: [], geolocation: [] },
  });
  app.use('*', (c, next) => (c.req.path === '/api/skill-files' ? next() : secure(c, next)));

  app.use('*', async (c, next) => {
    c.set('auth', auth);
    c.set('db', deps.db);
    await next();
  });

  // Health check — used by Playwright webServer readiness probe
  app.get('/api/health', (c) => c.json({ ok: true }));

  // Remote MCP endpoint + OAuth discovery. Before the better-auth catch-all:
  // it answers two of that handler's well-known paths. `/mcp` authenticates
  // with its own OAuth access tokens; its tools call this app in-process.
  app.route('/', mcpRoutes({
    auth,
    db: deps.db,
    baseURL,
    secret,
    production: process.env.VERCEL_ENV === 'production',
    dispatch: (req: Request, env: InProcessEnv) => app.fetch(req, env),
    skills,
  }));

  // Skill files behind signed links from `read_skill`: the signature is the
  // authentication, so this sits before the auth middleware too.
  app.route('/api', skillFileRoutes(skills, { baseURL, secret }));

  // Auth routes must remain unauthenticated
  app.route('/api', authRoutes(auth));

  // Cron endpoint: authenticated by CRON_SECRET rather than a session, so it
  // must sit BEFORE the auth middleware. See cronRoutes() for why this is the
  // one place orgId does not come from ctx.
  app.route('/api', cronRoutes());

  // Gated /api/* (skip the /api/auth/* paths)
  app.use('/api/*', async (c, next) => {
    if (c.req.path.startsWith('/api/auth/')) return next();
    return authMiddleware()(c, next);
  });

  app.route('/api', meRoutes());
  app.route('/api', organizationRoutes());
  app.route('/api', propertyRoutes());
  app.route('/api', propertyAccessRoutes());
  app.route('/api', apiTokenRoutes());
  app.route('/api', tenantRoutes());
  app.route('/api', contractRoutes());
  app.route('/api', contractTermsRoutes());
  app.route('/api', contractUtilityRoutes());
  app.route('/api', propertyTariffRoutes());
  app.route('/api', paymentRoutes());
  app.route('/api', costStatementRoutes());
  app.route('/api', reconciliationRoutes());
  app.route('/api', rentReductionRoutes());
  app.route('/api', reminderRoutes());
  app.route('/api', paymentBreakdownRoutes());
  app.route('/api', bankRoutes());

  return app;
}
