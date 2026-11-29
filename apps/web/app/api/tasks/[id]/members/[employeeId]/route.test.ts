/**
 * Proxy mode: one assignee is added to a task through the platform's PUT /tasks/:id/members/:employeeId, which leaves
 * the other assignees as they are. The platform's refusal or its missing route reaches the browser as it is.
 */
import { gauzyAnswers, gauzyUrl, restoreFetch, sentToGauzy, signedInRequest } from '@/test/api/forward-to-gauzy';
import { PUT } from './route';

afterEach(restoreFetch);

const URL = 'https://app.ever.team/api/tasks/task-1/members/employee-1?organizationId=organization-1';

function memberParams(id: string, employeeId: string) {
	return { params: Promise.resolve({ id, employeeId }) };
}

describe('PUT /api/tasks/:id/members/:employeeId', () => {
	it("adds the assignee through the platform's own call, in the organization asked", async () => {
		const fetchMock = gauzyAnswers(new Response(null, { status: 200 }));

		const response = await PUT(signedInRequest(URL, 'PUT', {}), memberParams('task-1', 'employee-1'));

		const sent = sentToGauzy(fetchMock);
		expect(sent.url).toBe(gauzyUrl('/tasks/task-1/members/employee-1?organizationId=organization-1'));
		expect(sent.method).toBe('PUT');
		expect(response.status).toBe(200);
	});

	it('answers the 404 of a platform without the route as it is, so the app can write the list instead', async () => {
		gauzyAnswers(Response.json({ statusCode: 404, message: 'Not Found' }, { status: 404 }));

		const response = await PUT(signedInRequest(URL, 'PUT', {}), memberParams('task-1', 'employee-1'));

		expect(response.status).toBe(404);
	});

	it('keeps each id one path segment', async () => {
		const fetchMock = gauzyAnswers(new Response(null, { status: 200 }));

		await PUT(signedInRequest(URL, 'PUT', {}), memberParams('../tasks', 'a/b'));

		expect(sentToGauzy(fetchMock).url).toBe(
			gauzyUrl('/tasks/..%2Ftasks/members/a%2Fb?organizationId=organization-1')
		);
	});

	it('sends nothing for a browser without a session', async () => {
		const fetchMock = gauzyAnswers(new Response(null, { status: 200 }));

		const response = await PUT(new Request(URL, { method: 'PUT' }), memberParams('task-1', 'employee-1'));

		expect(response.status).toBe(401);
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
