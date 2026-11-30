import { IGithubMetadata } from '@/core/types/interfaces/integrations/github-metadata';
import { serverFetch } from '../../fetch';
import qs from 'qs';
import { IGithubRepositories } from '@/core/types/interfaces/integrations/github-repositories';
import { IOrganizationProjectRepository } from '@/core/types/interfaces/project/organization-project';

/**
 * @param options `keepsStatusOnError`: a refusal whose body carries no status keeps the answer's HTTP status, so the
 * route passes it on instead of a 502.
 */
export function installGitHubIntegration(
	data: {
		tenantId: string;
		organizationId: string;
		installation_id: string;
		setup_action: string;
	},
	bearer_token: string,
	options: { keepsStatusOnError?: boolean } = {}
) {
	return serverFetch<any>({
		path: '/integration/github/install',
		method: 'POST',
		bearer_token,
		body: data,
		tenantId: data.tenantId,
		keepsStatusOnError: options.keepsStatusOnError
	});
}

export function oAuthEndpointAuthorization(data: any, bearer_token: string) {
	return serverFetch<any>({
		path: '/integration/github/oauth',
		method: 'POST',
		bearer_token,
		body: data,
		tenantId: data.tenantId
	});
}

export function getGithubIntegrationMetadataRequest(
	{
		tenantId,
		organizationId,
		integrationId
	}: {
		tenantId: string;
		organizationId: string;
		integrationId: string;
	},
	bearer_token: string
) {
	const query = qs.stringify({
		tenantId,
		organizationId
	});
	const encodedIntegrationId = encodeURIComponent(integrationId);
	return serverFetch<IGithubMetadata>({
		path: `/integration/github/${encodedIntegrationId}/metadata?${query}`,
		method: 'GET',
		bearer_token,
		tenantId: tenantId
	});
}

export function getGithubIntegrationRepositoriesRequest(
	{
		tenantId,
		organizationId,
		integrationId
	}: {
		tenantId: string;
		organizationId: string;
		integrationId: string;
	},
	bearer_token: string
) {
	const query = qs.stringify({
		tenantId,
		organizationId
	});
	const encodedIntegrationId = encodeURIComponent(integrationId);
	return serverFetch<IGithubRepositories>({
		path: `/integration/github/${encodedIntegrationId}/repositories?${query}`,
		method: 'GET',
		bearer_token,
		tenantId: tenantId
	});
}

export function projectRepositorySyncRequest(
	body: {
		installationId: string;
		organizationId: string;
		tenantId: string;
		repository: IOrganizationProjectRepository;
	},
	bearer_token: string
) {
	return serverFetch<any>({
		path: '/integration/github/repository/sync',
		method: 'POST',
		bearer_token,
		body: {
			installation_id: body.installationId,
			organizationId: body.organizationId,
			tenantId: body.tenantId,
			repository: body.repository
		},
		tenantId: body.tenantId
	});
}
