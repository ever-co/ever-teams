import { getActiveProjectIdCookie } from '@/core/lib/helpers/cookies';
import { APIService, getFallbackAPI } from '../../api.service';
import qs from 'qs';
import { GAUZY_API_BASE_SERVER_URL } from '@/core/constants/config/constants';
import { DeleteResponse, PaginationResponse } from '@/core/types/interfaces/common/data-response';
import { createTaskSchema, taskSchema, TCreateTask, TTask } from '@/core/types/schemas/task/task.schema';
import { TEmployee, ZodValidationError } from '@/core/types/schemas';
import {
	zodStrictApiResponseValidate,
	zodStrictPaginationResponseValidate
} from '@/core/lib/validation/zod-validators';
import { scopedReadConfig, type ScopedReadOptions } from '../../api-request-scope';
import { isTaskTrashEnabled } from '@/core/lib/utils/comments-trash-flags';
import { taskTrashService } from './task-trash.service';

// The flag is no task field, so it joins the body after the task validation. Gauzy keeps a time log on the project it
// was tracked under unless the update asks for the task's time to follow it.
function withTimeLogMove<T extends object>(body: T, moveTimeLogs: boolean | undefined): T & { moveTimeLogs?: true } {
	if (!moveTimeLogs) {
		return body;
	}
	return { ...body, moveTimeLogs: true };
}

// A field the caller left undefined keeps the service's default, as it does in proxy mode once the body is sent as JSON.
function fieldsSetBy<T extends object>(body: T): Partial<T> {
	const setEntries = Object.entries(body).filter(([, value]) => value !== undefined);
	return Object.fromEntries(setEntries) as Partial<T>;
}

/**
 * Enhanced Task Service with Zod validation
 *
 * This service extends the base APIService to add schema validation
 * for all API responses, ensuring data integrity and type safety.
 */
class TaskService extends APIService {
	get baseRelations() {
		return [
			'tags',
			'teams',
			'members',
			'members.user',
			'createdByUser',
			'linkedIssues',
			'linkedIssues.taskTo',
			'linkedIssues.taskFrom',
			'parent',
			'children',
			'estimations'
		];
	}

	/**
	 * Relations the team task list reads. Linked issues and estimations are one-to-many joins that
	 * multiply the rows behind /tasks/team, and only the task detail shows them and the creator, so
	 * they stay in `baseRelations`, loaded by getTaskById.
	 */
	get listRelations() {
		return ['tags', 'teams', 'members', 'members.user', 'parent', 'children'];
	}

	get baseQueries() {
		return {
			'where[organizationId]': this.organizationId,
			'where[tenantId]': this.tenantId,
			'join[alias]': 'task',
			'join[leftJoinAndSelect][members]': 'task.members',
			'join[leftJoinAndSelect][user]': 'members.user',
			'join[leftJoinAndSelect][estimations]': 'task.estimations',
			...this.relationQueries(this.baseRelations)
		};
	}

	private relationQueries(relations: string[]) {
		return Object.fromEntries(relations.map((relation, index) => [`relations[${index}]`, relation]));
	}
	/**
	 * Fetches a single task by its ID with validation
	 *
	 * @param {string} taskId - Task identifier
	 * @returns {Promise<TTask>} - Validated task data
	 * @throws ValidationError if response data doesn't match schema
	 */
	getTaskById = async (taskId: string): Promise<TTask> => {
		try {
			// The detail also reads its project, so that a project the API keeps from the reader can be named as one
			const relations = this.relationQueries([...this.baseRelations, 'project']);
			const query = qs.stringify({ ...this.baseQueries, ...relations, includeRootEpic: 'true' });

			const endpoint = GAUZY_API_BASE_SERVER_URL.value ? `/tasks/${taskId}?${query}` : `/tasks/${taskId}`;

			const response = await this.get<TTask>(endpoint);

			// Validate the response data using zod validation with enum normalization
			return zodStrictApiResponseValidate(taskSchema, response.data, 'getTaskById API response');
		} catch (error) {
			if (error instanceof ZodValidationError) {
				this.logger.error(
					'Task by ID validation failed:',
					{
						message: error.message,
						issues: error.issues,
						taskId
					},
					'TaskService'
				);
			}
			throw error;
		}
	};

	/**
	 * Fetches a paginated list of tasks with validation
	 *
	 * @param {string} projectId - Project identifier
	 * @param {number} [take] - Page size, capped at 100, only sent together with `page`
	 * @param {number} [page] - 1-based page number; without `take` and `page` the whole list is returned
	 * @returns {Promise<PaginationResponse<TTask>>} - Validated paginated tasks data
	 * @throws ValidationError if response data doesn't match schema
	 */
	getTasks = async ({
		projectId,
		options,
		take,
		page
	}: {
		projectId: string;
		options?: ScopedReadOptions;
		take?: number;
		page?: number;
	}): Promise<PaginationResponse<TTask>> => {
		try {
			const tenantId = options?.scope.tenantId ?? this.tenantId;
			const organizationId = options?.scope.organizationId ?? this.organizationId;
			const teamId = options?.scope.teamId ?? this.activeTeamId;
			const query = qs.stringify({
				...this.relationQueries(this.listRelations),
				'where[organizationId]': organizationId,
				'where[tenantId]': tenantId,
				'where[projectId]': projectId,
				'where[teams][0]': teamId,
				// Gauzy reads `skip` as a 1-based page number (0 yields a negative offset) and applies
				// no default order, so pages need an explicit stable sort to not overlap.
				...(take !== undefined && page !== undefined
					? {
							take: Math.min(take, 100),
							skip: Math.max(page, 1),
							'order[createdAt]': 'DESC',
							'order[id]': 'DESC'
						}
					: {})
			});
			const endpoint = `/tasks/team?${query}`;

			const response = await this.get<PaginationResponse<TTask>>(
				endpoint,
				options ? scopedReadConfig(options) : { tenantId: this.tenantId }
			);

			// Validate the response data using zod validation with enum normalization
			return zodStrictPaginationResponseValidate(taskSchema, response.data, 'getTasks API response');
		} catch (error) {
			if (error instanceof ZodValidationError) {
				this.logger.error(
					'Tasks validation failed:',
					{
						message: error.message,
						issues: error.issues,
						organizationId: this.organizationId,
						tenantId: this.tenantId,
						projectId,
						activeTeamId: this.activeTeamId
					},
					'TaskService'
				);
			}
			throw error;
		}
	};

	/**
	 * Adds one assignee to a task through the platform's own call, which leaves the other assignees as they are: two
	 * people adding themselves at the same time both stay. A platform without the call answers 404.
	 */
	addTaskMember = async (taskId: string, employeeId: string): Promise<void> => {
		const query = qs.stringify({ organizationId: this.organizationId });
		// The ids are encoded, so a value such as `../x` stays one path segment
		const path = `/tasks/${encodeURIComponent(taskId)}/members/${encodeURIComponent(employeeId)}`;
		await this.put(`${path}?${query}`);
	};

	/**
	 * Deletes a task by its ID with validation
	 *
	 * @param {string} taskId - Task identifier
	 * @returns {Promise<DeleteResponse>} - Delete operation response
	 */
	deleteTask = async (taskId: string): Promise<DeleteResponse> => {
		try {
			// With the trash on (NEXT_PUBLIC_TASK_TRASH_ENABLED) and kept by the platform (GAUZY_TASK_TRASH_ENABLED), a
			// delete moves the task there: the platform's soft delete, which the trash restores or deletes for good.
			// Where the platform keeps no trash the delete stays permanent, as before: nobody could restore it. When
			// the platform gives no clear answer, the check throws and nothing is deleted.
			if (isTaskTrashEnabled() && (await taskTrashService.isAvailable())) {
				await this.delete(`/tasks/${encodeURIComponent(taskId)}/soft`);
				return { raw: [], affected: 1 };
			}
			const response = await this.delete<DeleteResponse>(`/tasks/${taskId}`);

			// Note: Delete operations typically return a simple response, not the deleted entity
			// So we don't validate against task schema here
			return response.data;
		} catch (error) {
			if (error instanceof ZodValidationError) {
				this.logger.error(
					'Task deletion validation failed:',
					{
						message: error.message,
						issues: error.issues,
						taskId
					},
					'TaskService'
				);
			}
			throw error;
		}
	};

	/**
	 * Determines the type of member based on its structure
	 */
	private getMemberType(member: TEmployee): 'DirectEmployee' | 'OrganizationTeamEmployee' {
		return member?.employeeId ? 'OrganizationTeamEmployee' : 'DirectEmployee';
	}

	/**
	 * Normalizes a DirectEmployee member structure
	 */
	private normalizeDirectEmployee(member: TEmployee, index: number): TEmployee | null {
		const userId = member?.userId || member?.user?.id;
		if (!userId) {
			console.warn(`❌ Direct Employee at index ${index} has no userId - filtering out`);
			return null;
		}
		return member;
	}

	/**
	 * Normalizes an OrganizationTeamEmployee member to userId-based structure
	 */
	private normalizeOrganizationTeamEmployee(member: TEmployee, index: number): TEmployee | null {
		const userId = member?.employee?.user?.id;
		if (!userId) {
			console.warn(`❌ OrganizationTeamEmployee at index ${index} has no user.id - filtering out`);
			return null;
		}

		return {
			...member?.employee,
			userId,
			user: member?.employee?.user,
			// Preserve OrganizationTeamEmployee properties
			organizationTeamId: member?.organizationTeamId,
			isManager: member?.isManager,
			isTrackingEnabled: member?.isTrackingEnabled
		} as TEmployee;
	}

	/**
	 * Normalizes task members to ensure consistent userId-based structure
	 */
	private normalizeTaskMembers(members: TEmployee[]): TEmployee[] {
		if (!members?.length) return [];

		return members
			.map((member, index) => {
				const memberType = this.getMemberType(member);

				return memberType === 'DirectEmployee'
					? this.normalizeDirectEmployee(member, index)
					: this.normalizeOrganizationTeamEmployee(member, index);
			})
			.filter(Boolean) as TEmployee[];
	}
	/**
	 * Updates an existing task with validation
	 *
	 * @param {string} taskId - Task identifier
	 * @param {Partial<TTask>} body - Partial task update data
	 * @returns {Promise<PaginationResponse<TTask>>} - Updated tasks list or single task response
	 * @throws ValidationError if input or response data doesn't match schema
	 */

	updateTask = async ({
		taskId,
		data,
		moveTimeLogs
	}: {
		taskId: string;
		data: Partial<TTask>;
		moveTimeLogs?: boolean;
	}): Promise<TTask> => {
		try {
			// Normalize member structures to prevent FK constraint violations
			const cleanedData: Partial<TTask> = { ...data };

			if ('members' in data) {
				cleanedData.members = this.normalizeTaskMembers(data.members ?? []);
			}

			// Validate input data before sending (partial validation) Now safe to validate since we normalized the member structures
			const validatedInput = zodStrictApiResponseValidate(
				taskSchema.partial(),
				cleanedData,
				'updateTask input data'
			) as Partial<TTask>;
			// The task's project is read for display (#5385), never written back: an API that only handles a move would save
			// the old relation over a removed project (Gauzy master keeps the task's project when `projectId` is null)
			const writableInput = { ...validatedInput };
			delete writableInput.project;
			if (GAUZY_API_BASE_SERVER_URL.value) {
				const nBody = { ...writableInput };
				delete nBody.selectedTeam;
				delete nBody.rootEpic;
				const directBody = withTimeLogMove(nBody, moveTimeLogs);

				const response = await this.put<TTask>(`/tasks/${taskId}`, directBody);

				return zodStrictApiResponseValidate(taskSchema, response.data, 'updateTask API response');
			}

			const proxyBody = withTimeLogMove(writableInput, moveTimeLogs);
			const response = await this.put<TTask>(`/tasks/${taskId}`, proxyBody);

			// Validate the response data
			return zodStrictApiResponseValidate(taskSchema, response.data, 'updateTask API response');
		} catch (error) {
			if (error instanceof ZodValidationError) {
				this.logger.error(
					'Task update validation failed:',
					{
						message: error.message,
						issues: error.issues,
						taskId
					},
					'TaskService'
				);
			}
			throw error;
		}
	};

	/**
	 * Creates a new task with validation
	 *
	 * @param {Partial<TCreateTask> & { title: string }} body - New task data
	 * @returns {Promise<PaginationResponse<TTask>>} - Created task or updated tasks list
	 * @throws ValidationError if input or response data doesn't match schema
	 */
	createTask = async (body: Partial<TCreateTask> & { title: string }): Promise<PaginationResponse<TTask>> => {
		try {
			if (GAUZY_API_BASE_SERVER_URL.value) {
				const organizationId = this.organizationId;
				const teamId = this.activeTeamId;
				const tenantId = this.tenantId;
				const projectId = getActiveProjectIdCookie();
				const title = body.title.trim() || '';

				const datas: TCreateTask = {
					description: '',
					teams: [
						{
							id: teamId
						}
					],
					tags: [],
					organizationId,
					tenantId,
					projectId,
					estimate: 0,
					...fieldsSetBy(body),
					title // this must be called after ...body
				};

				// Validate input data before sending
				const validatedInput = zodStrictApiResponseValidate(
					createTaskSchema,
					datas,
					'createTask input data'
				) as TCreateTask;

				const { data: createdTask } = await this.post<TTask>('/tasks', validatedInput, { tenantId });

				// The task exists from here on. A failed list refresh must not read as a failed creation,
				// or the user retries and creates it twice; callers refresh the task lists on success.
				try {
					return await this.getTasks({ projectId });
				} catch (error) {
					this.logger.warn(
						'Task created but the task list refresh failed:',
						{ message: error instanceof Error ? error.message : String(error) },
						'TaskService'
					);
					// Hand back the created task so the caller can still activate it. The API echoes `teams` as
					// the `{ id }` refs sent above, which the team schema rejects, so they are left out.
					const created = taskSchema.omit({ teams: true }).safeParse(createdTask);
					return created.success ? { items: [created.data], total: 1 } : { items: [], total: 0 };
				}
			}

			const api = await getFallbackAPI();
			const response = await api.post<PaginationResponse<TTask>>('/tasks/team', body);

			// Validate the response data
			return zodStrictPaginationResponseValidate(taskSchema, response.data, 'createTask API response');
		} catch (error) {
			if (error instanceof ZodValidationError) {
				this.logger.error(
					'Task creation validation failed:',
					{
						message: error.message,
						issues: error.issues
					},
					'TaskService'
				);
			}
			throw error;
		}
	};

	/**
	 * Deletes an employee from tasks with validation
	 *
	 * @param {string} employeeId - Employee identifier
	 * @param {string} [organizationTeamId] - The team whose tasks the employee leaves; the active team when not given
	 * @returns {Promise<DeleteResponse>} - Delete operation response
	 */
	deleteEmployeeFromTasks = async (employeeId: string, organizationTeamId?: string): Promise<DeleteResponse> => {
		const teamId = organizationTeamId || this.activeTeamId;
		try {
			const response = await this.delete<DeleteResponse>(
				`/tasks/employee/${employeeId}?organizationTeamId=${teamId}`
			);
			return response.data;
		} catch (error) {
			if (error instanceof ZodValidationError) {
				this.logger.error(
					'Delete employee from tasks validation failed:',
					{
						message: error.message,
						issues: error.issues,
						employeeId,
						organizationTeamId: teamId
					},
					'TaskService'
				);
			}
			throw error;
		}
	};

	/**
	 * Fetches tasks by employee ID with validation
	 *
	 * @param {string} employeeId - Employee identifier
	 * @param {string} organizationTeamId - Team the tasks are scoped to
	 * @returns {Promise<TTask[]>} - Validated array of tasks
	 * @throws ValidationError if response data doesn't match schema
	 */
	getTasksByEmployeeId = async ({
		employeeId,
		organizationTeamId
	}: {
		employeeId: string;
		/** Optional, as before #4546: without it the employee's tasks of every team are returned */
		organizationTeamId?: string;
	}): Promise<TTask[]> => {
		try {
			const organizationId = this.organizationId;
			const tenantId = this.tenantId;
			const obj = {
				'where[tenantId]': tenantId,
				'where[organizationId]': organizationId,
				// Gauzy passes `where` to the ORM unchanged on this endpoint and never reads a root `teams` key.
				...(organizationTeamId ? { 'where[teams][id]': organizationTeamId } : {})
			} as Record<string, string>;
			const query = qs.stringify(obj);

			const response = await this.get<TTask[]>(`/tasks/employee/${employeeId}?${query}`);

			// Validate the response data using zod validation with enum normalization
			return response.data.map((task) =>
				zodStrictApiResponseValidate(taskSchema, task, 'getTasksByEmployeeId API response')
			);
		} catch (error) {
			if (error instanceof ZodValidationError) {
				this.logger.error(
					'Tasks by employee ID validation failed:',
					{
						message: error.message,
						issues: error.issues,
						employeeId,
						organizationTeamId
					},
					'TaskService'
				);
			}
			throw error;
		}
	};
}

export const taskService = new TaskService(GAUZY_API_BASE_SERVER_URL.value);
