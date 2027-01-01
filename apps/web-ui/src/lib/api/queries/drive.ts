import { infiniteQueryOptions, mutationOptions, queryOptions } from '@tanstack/react-query'

import type {
  CategoryFilters,
  DriveAction,
  MetadataView,
  StarRequest,
  DriveEntry,
} from '../services/types/s3'

import { services } from '../services'
import { loadStars } from './starred'
import { trashPage, type TrashCursor } from './trash-page'

export const DRIVE_LIST_QUERY_KEY = (
  wsId: string,
  prefix = '',
  account = '',
  accounts = '',
  providers = '',
  limit = 200
) => ['drive', wsId, 'list', prefix, account, accounts, providers, limit]

const list = (
  wsId: string,
  prefix = '',
  account = '',
  accounts = '',
  providers = '',
  limit = 200
) =>
  infiniteQueryOptions({
    queryKey: DRIVE_LIST_QUERY_KEY(wsId, prefix, account, accounts, providers, limit),
    initialPageParam: 0,
    queryFn: async ({ pageParam }) =>
      (
        await services.s3.drive.list(wsId, {
          prefix,
          account,
          accounts,
          providers,
          offset: pageParam,
          limit,
        })
      ).data,
    getNextPageParam: ({ metadata }, _, offset) => {
      const next = (metadata.offset ?? offset) + Number(metadata.limit ?? limit)
      return next > offset && next < (metadata.total ?? 0) ? next : undefined
    },
    enabled: !!wsId,
    staleTime: 60_000,
    retry: false,
  })

const search = (wsId: string, term: string, account = '', accounts = '', providers = '') =>
  infiniteQueryOptions({
    queryKey: ['drive', wsId, 'search', term, account, accounts, providers],
    initialPageParam: '',
    queryFn: async ({ pageParam, signal }) =>
      (
        await services.s3.drive.search(
          wsId,
          {
            term,
            account: account || undefined,
            accounts: accounts || undefined,
            providers: providers || undefined,
            cursor: pageParam,
          },
          signal
        )
      ).data,
    getNextPageParam: ({ metadata }, _, __, tokens) => {
      const next = metadata.next_cursor
      return typeof next === 'string' && next && !tokens.includes(next) ? next : undefined
    },
    enabled: !!wsId && [...term].length >= 2 && [...term].length <= 200,
    retry: false,
  })

const googleItems = (wsId: string, accounts: string[], view: 'starred' | 'shared') =>
  queryOptions({
    queryKey: ['drive', wsId, view + '-google', accounts],
    queryFn: ({ signal }) => loadStars(wsId, accounts, signal, services.s3.drive.metadata, view),
    enabled: !!wsId && accounts.length > 0,
    staleTime: 60_000,
    retry: false,
  })

export const driveQueries = {
  starred: (wsId: string, accounts: string[]) => googleItems(wsId, accounts, 'starred'),
  shared: (wsId: string, accounts: string[]) => googleItems(wsId, accounts, 'shared'),
  list,
  categories: (wsId: string, filters: CategoryFilters) =>
    infiniteQueryOptions({
      queryKey: ['drive', wsId, 'categories', filters],
      initialPageParam: '',
      queryFn: async ({ pageParam, signal }) =>
        (
          await services.s3.drive.categories(
            wsId,
            { ...filters, cursor: pageParam || undefined },
            signal
          )
        ).data,
      getNextPageParam: ({ metadata }, _, __, tokens) => {
        const next = metadata.next_cursor
        return typeof next === 'string' && next && !tokens.includes(next) ? next : undefined
      },
      enabled: !!wsId,
      retry: false,
      gcTime: 0,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    }),
  search,
  star: (wsId: string) =>
    mutationOptions({
      mutationFn: (request: StarRequest) => services.s3.drive.star(wsId, request),
      onSuccess: (_, __, ___, { client }) =>
        Promise.all([
          client.invalidateQueries({ queryKey: ['drive', wsId] }),
          client.invalidateQueries({ queryKey: ['s3/recent-files', wsId] }),
        ]),
    }),
  pinned: (wsId: string, account: string) =>
    queryOptions({
      queryKey: ['drive', wsId, 'pinned', account],
      queryFn: async ({ signal }) => {
        const folders: DriveEntry[] = []
        let token = ''
        const seen = new Set<string>()
        let partial = false
        do {
          if (seen.has(token)) throw new Error('Repeated Google cursor')
          seen.add(token)
          const { data: page } = await services.s3.drive.metadata(
            wsId,
            { account, view: 'starred-folders', term: '', token },
            signal
          )
          folders.push(...page.data.filter((entry) => !entry.read_only && !entry.unlinked))
          partial ||= !!page.metadata.partial
          token = String(page.metadata.next_token ?? '')
        } while (token && folders.length < 8 && seen.size < 5)
        return { folders, more: !!token, partial }
      },
      staleTime: 60_000,
      retry: false,
    }),
  metadata: (wsId: string, account: string, view: MetadataView, term = '') =>
    infiniteQueryOptions({
      queryKey: ['drive', wsId, 'metadata', account, view, term],
      initialPageParam: '',
      queryFn: async ({ pageParam, signal }) =>
        (await services.s3.drive.metadata(wsId, { account, view, term, token: pageParam }, signal))
          .data,
      getNextPageParam: (page, _, __, tokens) => {
        const next = page.metadata.next_token
        return typeof next === 'string' && next && !tokens.includes(next) ? next : undefined
      },
      enabled: !!wsId && !!account && (view !== 'search' || !!term),
      retry: false,
    }),
  /** One list over several accounts. Accounts that fail are named, not hidden. */
  trash: (wsId: string, accounts: string[]) =>
    infiniteQueryOptions({
      queryKey: ['drive', wsId, 'metadata', 'trash', accounts],
      initialPageParam: accounts.map((account): TrashCursor => ({ account, tokens: [''] })),
      queryFn: ({ pageParam, signal }) =>
        trashPage(pageParam, (account, token) =>
          services.s3.drive
            .metadata(wsId, { account, view: 'trash', term: '', token }, signal)
            .then((response) => response.data)
        ),
      getNextPageParam: (page) => (page.next.length ? page.next : undefined),
      enabled: !!wsId && accounts.length > 0,
      retry: false,
    }),
  execute: (wsId: string, onChange: (wsId: string, request: DriveAction) => void) =>
    mutationOptions({
      mutationFn: (request: DriveAction) => services.s3.drive.execute(wsId, request),
      onSuccess: async (_, request, _result, { client }) => {
        if (request.action === 'download') return
        onChange(wsId, request)
        await Promise.all([
          client.invalidateQueries({ queryKey: ['s3/recent-files', wsId] }),
          client.invalidateQueries({ queryKey: ['drive', wsId] }),
          client.invalidateQueries({ queryKey: ['storage/accounts/quota', request.account] }),
        ])
      },
    }),
} as const
