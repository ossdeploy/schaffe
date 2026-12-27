import { useQuery } from '@tanstack/react-query';
import type { Membership, Person } from '@schaffe/shared';
import { inList, rest, restAll } from './client';
import { qk } from './keys';

export function usePersonMemberships(personId: string, enabled = true) {
  return useQuery({
    queryKey: qk.memberships.byPerson(personId),
    enabled,
    queryFn: async ({ signal }) =>
      (await rest<Membership[]>('memberships', { params: { person_id: `eq.${personId}`, order: 'is_current.desc,valid_from.desc' }, signal })).data,
  });
}

export type UnitMember = Membership & {
  person: Pick<Person, 'job_title' | 'status' | 'worker_type' | 'email' | 'location'> | null;
};

/** Current memberships of a unit, or of the unit and all its descendants (`subtreeIds`). */
export function useUnitMembers(orgUnitId: string, subtreeIds?: string[]) {
  return useQuery({
    queryKey: subtreeIds ? [...qk.memberships.byUnit(orgUnitId), 'subtree'] : qk.memberships.byUnit(orgUnitId),
    enabled: !subtreeIds || subtreeIds.length > 0,
    queryFn: ({ signal }) =>
      restAll<UnitMember>(
        'memberships',
        {
          select: '*,person:people(job_title,status,worker_type,email,location)',
          org_unit_id: subtreeIds ? inList(subtreeIds) : `eq.${orgUnitId}`,
          is_current: 'is.true',
          order: 'role.desc,person_name.asc',
        },
        signal,
      ),
  });
}
