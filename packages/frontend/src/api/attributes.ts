import { useQuery } from '@tanstack/react-query';
import type { AttributeDefinition, PersonAttribute } from '@kollege/shared';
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
