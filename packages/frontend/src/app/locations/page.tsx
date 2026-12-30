import { Link } from '@tanstack/react-router';
import type { Workplace } from '@schaffe/shared';
import { App, Button, Card, Form, Input, Modal } from 'antd';
import { useState } from 'react';
import { useMe } from '@/api/auth';
import { usePeopleByCountry } from '@/api/people';
import { useSaveWorkplace, useWorkplaces } from '@/api/workplaces';
import { PeopleMap } from '@/components/people/PeopleMap';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState, QueryError } from '@/components/ui/states';
import { UrlTable } from '@/components/ui/UrlTable';
import { isRemote, parseCoordinates } from '@/lib/coordinates';
import { lang, tr } from '@/lib/i18n';

interface Row {
  name: string;
  /** ISO 3166-1 alpha-2, of the people there */
  countries: string[];
  people: number;
  workplace: Workplace | undefined;
}

const countryNames = new Intl.DisplayNames([lang], { type: 'region' });

/** Where people work: map and list. HR sets the address, the coordinates and the legal entity. */
export default function LocationsPage() {
  const isHr = useMe().data?.role === 'schaffe_hr';
  const people = usePeopleByCountry({});
  const workplaces = useWorkplaces();
  const [editing, setEditing] = useState<Row | null>(null);
  const failed = [people, workplaces].find((x) => x.isError);

  const saved = new Map((workplaces.data ?? []).map((w) => [w.name, w]));
  const counts = new Map(people.data?.locations ?? []);
  const rows: Row[] = [...new Set([...counts.keys(), ...saved.keys()])].map((name) => ({
    name,
    countries: (people.data?.countries ?? []).filter((c) => c.locations.some(([l]) => l === name)).map((c) => countryNames.of(c.country) ?? c.country),
    people: counts.get(name) ?? 0,
    workplace: saved.get(name),
  }));

  return (
    <div className="k-page">
      <PageHeader title={tr('Locations')} subtitle={tr('Where people work')} />
      <Card className="k-card">
        <PeopleMap filters={{}} />
      </Card>
      <Card className="k-card" styles={{ body: { padding: 0 } }}>
        {failed ? (
          <QueryError error={failed.error} onRetry={() => void failed.refetch()} />
        ) : (
          <UrlTable<Row>
            rowKey="name"
            size="middle"
            dataSource={rows}
            loading={people.isPending || workplaces.isPending}
            pagination={{ pageSize: 25, hideOnSinglePage: true }}
            scroll={{ x: 900 }}
            locale={{ emptyText: <EmptyState title={tr('Nobody has a location yet')} /> }}
            columns={[
              { title: tr('Location'), dataIndex: 'name', sorter: (a, b) => a.name.localeCompare(b.name), render: (v: string) => <span style={{ fontWeight: 550 }}>{v}</span> },
              { title: tr('Address'), key: 'address', render: (_, r) => (r.workplace?.address ? <span style={{ whiteSpace: 'pre-line' }}>{r.workplace.address}</span> : <span className="k-muted">—</span>) },
              { title: tr('Country'), key: 'country', render: (_, r) => r.countries.join(', ') || '—' },
              { title: tr('Legal entity'), key: 'entity', render: (_, r) => r.workplace?.legal_entity ?? <span className="k-muted">—</span> },
              {
                title: tr('People'),
                dataIndex: 'people',
                align: 'right',
                width: 110,
                sorter: (a, b) => a.people - b.people,
                defaultSortOrder: 'descend',
                render: (n: number, r) =>
                  n > 0 ? (
                    <Link to="/people" search={{ loc: r.name }} className="k-link k-tabular">
                      {n}
                    </Link>
                  ) : (
                    <span className="k-muted">0</span>
                  ),
              },
              ...(isHr
                ? [
                    {
                      key: 'actions',
                      width: 90,
                      // people who work remotely have no workplace
                      render: (_: unknown, r: Row) =>
                        !isRemote(r.name) && (
                          <Button size="small" aria-label={tr('Edit {name}', { name: r.name })} onClick={() => setEditing(r)}>
                            {tr('Edit')}
                          </Button>
                        ),
                    },
                  ]
                : []),
            ]}
          />
        )}
      </Card>
      {editing && <LocationDialog row={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function LocationDialog({ row: { name, workplace: w }, onClose }: { row: Row; onClose: () => void }) {
  const [form] = Form.useForm<{ at: string; entity: string; address: string }>();
  const save = useSaveWorkplace();
  const { message } = App.useApp();
  return (
    <Modal open title={name} okText={tr('Save')} onCancel={onClose} onOk={form.submit} okButtonProps={{ loading: save.isPending }}>
      <Form
        form={form}
        layout="vertical"
        initialValues={{ at: w?.latitude != null ? `${w.latitude}, ${w.longitude}` : '', entity: w?.legal_entity ?? '', address: w?.address ?? '' }}
        onFinish={({ at, entity, address }) =>
          save.mutate(
            { name, ...(parseCoordinates(at) ?? { latitude: null, longitude: null }), legal_entity: entity.trim() || null, address: address.trim() || null },
            { onSuccess: onClose, onError: (e) => void message.error(e.message) },
          )
        }
      >
        <Form.Item name="address" label={tr('Address')}>
          <Input.TextArea autoSize={{ minRows: 2, maxRows: 5 }} maxLength={500} placeholder={tr('Street and number\nPostcode and city')} />
        </Form.Item>
        <Form.Item name="entity" label={tr('Legal entity')} extra={tr('The company that runs this location, if it has one of its own.')}>
          <Input maxLength={200} />
        </Form.Item>
        <Form.Item
          name="at"
          label={tr('Coordinates')}
          extra={tr('Puts the location on the map. Copy them from any map service, e.g. 47.99590, 7.85222.')}
          rules={[{ validator: (_, v?: string) => (!v?.trim() || parseCoordinates(v) ? Promise.resolve() : Promise.reject(new Error(tr('Enter latitude and longitude, e.g. 47.99590, 7.85222')))) }]}
        >
          <Input placeholder={tr('Latitude, longitude')} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
