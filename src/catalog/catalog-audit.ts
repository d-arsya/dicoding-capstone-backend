import type { EntityManager } from 'typeorm';
import type { AuthService } from '../auth/auth.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';

export async function audit(
  authService: AuthService,
  manager: EntityManager,
  actor: AuthenticatedUser,
  action: string,
  targetId: string,
  requestId: string | null,
  metadata: Record<string, unknown>,
) {
  await authService.writeAudit(manager, {
    tenantId: actor.tenantId,
    actorUserId: actor.id,
    action,
    targetType: 'master_data',
    targetId,
    requestId,
    metadata,
  });
}
