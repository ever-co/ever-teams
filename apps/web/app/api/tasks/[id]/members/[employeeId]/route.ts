import { forwardToGauzy } from '@/core/services/server/forward-to-gauzy';

type RouteContext = { params: Promise<{ id: string; employeeId: string }> };

// The ids are encoded, so a value such as `../x` stays one path segment and cannot reach another endpoint.
async function gauzyPathOf({ params }: RouteContext): Promise<string> {
	const { id, employeeId } = await params;
	return `/tasks/${encodeURIComponent(id)}/members/${encodeURIComponent(employeeId)}`;
}

/**
 * Proxy mode twin of the platform's `PUT /tasks/{id}/members/{employeeId}`: adds one assignee to a task and leaves the
 * others as they are. The platform checks who may add whom; a platform without the route answers 404.
 */
export async function PUT(req: Request, context: RouteContext) {
	return forwardToGauzy(req, await gauzyPathOf(context));
}
