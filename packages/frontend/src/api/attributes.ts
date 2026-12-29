import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AttributeDefinition, PersonAttribute } from '@schaffe/shared';
import { isoDate } from '@/lib/format';
import { rest } from './client';
import { qk } from './keys';

export function usePersonAttributes(personId: string) {
  return useQuery({
    queryKey: qk.attributes.byPerson(personId),
    queryFn: async ({ signal }) =>
      (await rest<PersonAttribute[]>('person_attributes', { params: { person_id: `eq.${personId}`, order: 'label.asc,valid_from.desc' }, signal })).data,
  });
}

export function useAttributeDefinitions() {
  return useQuery({
    queryKey: qk.attributes.definitions,
    queryFn: async ({ signal }) => (await rest<AttributeDefinition[]>('attribute_definitions', { signal })).data,
    staleTime: 30 * 60_000,
  });
}

/** An empty text removes the description. Earlier versions stay in the change log. */
export function useSaveJobDescription(personId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, text }: { id?: string; text: string }) => {
      if (id) await rest('person_attributes', { method: text ? 'PATCH' : 'DELETE', params: { id: `eq.${id}` }, body: text ? { value: text } : undefined });
      else if (text) await rest('person_attributes', { method: 'POST', body: { person_id: personId, attribute_key: 'job_description', value: text, valid_from: isoDate() } });
    },
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: qk.attributes.byPerson(personId) }), qc.invalidateQueries({ queryKey: qk.whoDoesWhat })]),
  });
}
