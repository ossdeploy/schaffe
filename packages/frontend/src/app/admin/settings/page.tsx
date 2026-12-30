import { FEATURES, type FeatureKey } from '@schaffe/shared';
import { useNavigate } from '@tanstack/react-router';
import { App, Card, Switch, Tabs } from 'antd';
import { useMe } from '@/api/auth';
import { useFeatures, useSetFeature } from '@/api/features';
import { PageHeader } from '@/components/ui/PageHeader';
import { NotFound } from '@/components/ui/states';
import { validateSettingsSearch } from '@/lib/search-params';
import { settingsRoute } from '@/router';
import { RetentionTab } from './RetentionTab';
import { tr } from '@/lib/i18n';

const LABELS: Record<FeatureKey, { label: string; description: string }> = {
  growth_talks: { label: tr('Growth talks'), description: tr('Regular talks between employees and their managers') },
  okrs: { label: tr('OKRs'), description: tr('Objectives and key results of the company, units and people') },
  goals: { label: tr('Goals'), description: tr('Goals tied to the bonus') },
  trainings: { label: tr('Trainings'), description: tr('Courses, assignments and compliance') },
  positions: { label: tr('Open positions'), description: tr('Jobs to fill. Switched off, the career page is off too.') },
  careers: { label: tr('Career page'), description: tr('Public, without signing in, at /careers: the open positions that are announced externally') },
  job_titles: { label: tr('Job titles'), description: tr('What each job title entails') },
};

/** Settings of the whole company (HR). */
export default function SettingsPage() {
  const isHr = useMe().data?.role === 'schaffe_hr';
  const { tab = 'features' } = validateSettingsSearch({ ...settingsRoute.useSearch() });
  const navigate = useNavigate();
  if (!isHr) return <NotFound what="Page" />;

  return (
    <div className="k-page">
      <PageHeader title={tr('Settings')} />
      <Tabs
        activeKey={tab}
        onChange={(k) => void navigate({ to: '/admin/settings', search: validateSettingsSearch({ tab: k }) })}
        items={[
          { key: 'features', label: tr('Features') },
          { key: 'retention', label: tr('Retention') },
        ]}
        className="k-growth-tabs"
      />
      {tab === 'features' && <FeaturesTab />}
      {tab === 'retention' && <RetentionTab />}
    </div>
  );
}

/** Which parts of the app are in use. People and org units are always on. */
function FeaturesTab() {
  const isOn = useFeatures();
  const setFeature = useSetFeature();
  const { message } = App.useApp();

  return (
    <Card>
      <p className="k-muted">{tr('Switching a feature off hides it for everyone. Its data is kept and is back when you switch it on again. People and org units are always on.')}</p>
      {FEATURES.map((key) => {
        const { label, description } = LABELS[key];
        return (
          <div key={key} style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '10px 0' }}>
            <Switch
              aria-label={label}
              checked={isOn(key) ?? false}
              loading={isOn(key) === undefined || (setFeature.isPending && setFeature.variables.key === key)}
              onChange={(enabled) =>
                setFeature.mutate(
                  { key, enabled },
                  { onSuccess: () => void message.success(enabled ? tr('{label} switched on', { label }) : tr('{label} switched off', { label })), onError: (e) => void message.error(e.message) },
                )
              }
            />
            <div>
              <div style={{ fontWeight: 550 }}>{label}</div>
              <div className="k-muted">{description}</div>
            </div>
          </div>
        );
      })}
    </Card>
  );
}
