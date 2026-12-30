import { createRootRoute, createRoute, createRouter, Navigate, Outlet, redirect, RouterProvider } from '@tanstack/react-router';
import type { FeatureKey } from '@schaffe/shared';
import type { ComponentType } from 'react';
import LoginPage from './app/login/page';
import CareersPage from './app/careers/page';
import CareerJobPage from './app/careers/[jobId]/page';
import Page404 from './app/Page404';
import PeoplePage from './app/people/page';
import PersonPage from './app/people/[personId]/page';
import OrgUnitsPage from './app/org-units/page';
import LocationsPage from './app/locations/page';
import OrgUnitPage from './app/org-units/[orgUnitId]/page';
import JobTitlesPage from './app/job-titles/page';
import DeadlinesPage from './app/deadlines/page';
import GrowthTalksPage from './app/growth-talks/page';
import GrowthTalkPage from './app/growth-talks/[talkId]/page';
import SettingsPage from './app/admin/settings/page';
import AccessPage from './app/admin/access/page';
import AccessTokensPage from './app/access-tokens/page';
import ConnectPage from './app/connect/page';
import ChangesPage from './app/admin/changes/page';
import GoalsPage from './app/goals/page';
import OkrsPage from './app/okrs/page';
import OkrPage from './app/okrs/[okrId]/page';
import PointInTimePage from './app/admin/point-in-time/page';
import RbacPage from './app/admin/rbac/page';
import PositionsPage from './app/positions/page';
import PositionPage from './app/positions/[positionId]/page';
import TrainingsPage from './app/trainings/page';
import TrainingPage from './app/trainings/[trainingId]/page';
import { hasDataAccess, useMe } from './api/auth';
import { useFeatures } from './api/features';
import { RequireAuth } from './components/auth/RequireAuth';
import Shell from './components/layout/Shell';
import { NotFound } from './components/ui/states';
import { validateChangesSearch, validateConnectSearch, validateGoalsSearch, validateGrowthSearch, validateDeadlinesSearch, validateLoginSearch, validateOkrsSearch, validateJobTitlesSearch, validateOrgUnitSearch, validateOrgUnitsSearch, validatePeopleSearch, validatePersonSearch, validatePointInTimeSearch, validatePositionsSearch, validateSettingsSearch, validateTrainingsSearch } from './lib/search-params';

/** The page, unless HR has switched the feature off (/admin/settings). */
const ifOn = (feature: FeatureKey, Page: ComponentType) =>
  function FeaturePage() {
    const on = useFeatures()(feature);
    if (on === undefined) return null;
    return on ? <Page /> : <NotFound what="Page" />;
  };

const rootRoute = createRootRoute({
  component: Outlet,
  notFoundComponent: Page404,
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  validateSearch: validateLoginSearch,
  component: LoginPage,
});

/** Public, without signing in: nothing of the app may load here. */
const careersRoute = createRoute({ getParentRoute: () => rootRoute, path: '/careers', component: CareersPage });
export const careerJobRoute = createRoute({ getParentRoute: () => rootRoute, path: '/careers/$jobId', component: CareerJobPage });

/** Pathless layout: auth guard + app shell for everything except /login and /careers. */
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  component: () => (
    <RequireAuth>
      <Shell>
        <Outlet />
      </Shell>
    </RequireAuth>
  ),
  notFoundComponent: Page404,
});

const indexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/',
  component: function Index() {
    return <Navigate to={hasDataAccess(useMe().data) ? '/people' : '/admin/access'} replace />;
  },
});

export const peopleRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/people',
  validateSearch: validatePeopleSearch,
  component: PeoplePage,
});

export const personRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/people/$personId',
  validateSearch: validatePersonSearch,
  component: PersonPage,
});

export const orgUnitsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/org-units',
  validateSearch: validateOrgUnitsSearch,
  component: OrgUnitsPage,
});

export const orgUnitRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/org-units/$orgUnitId',
  validateSearch: validateOrgUnitSearch,
  component: OrgUnitPage,
});

export const locationsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/locations',
  component: LocationsPage,
});

export const jobTitlesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/job-titles',
  validateSearch: validateJobTitlesSearch,
  component: ifOn('job_titles', JobTitlesPage),
});

export const deadlinesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/deadlines',
  validateSearch: validateDeadlinesSearch,
  component: DeadlinesPage,
});

export const growthTalksRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/growth-talks',
  validateSearch: validateGrowthSearch,
  component: ifOn('growth_talks', GrowthTalksPage),
});

export const growthTalkRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/growth-talks/$talkId',
  component: ifOn('growth_talks', GrowthTalkPage),
});

export const changesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/admin/changes',
  validateSearch: validateChangesSearch,
  component: ChangesPage,
});

const accessTokensRoute = createRoute({ getParentRoute: () => appRoute, path: '/access-tokens', component: AccessTokensPage });

const connectRoute = createRoute({ getParentRoute: () => appRoute, path: '/connect', validateSearch: validateConnectSearch, component: ConnectPage });

const accessRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/admin/access',
  component: AccessPage,
});

const rbacRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/admin/rbac',
  component: RbacPage,
});

export const settingsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/admin/settings',
  validateSearch: validateSettingsSearch,
  component: SettingsPage,
});

export const goalsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/goals',
  validateSearch: validateGoalsSearch,
  component: ifOn('goals', GoalsPage),
});

/** Links from before OKRs moved to /okrs. */
const oldOkrRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/goals/$okrId',
  component: function OldOkr() {
    return <Navigate to="/okrs/$okrId" params={{ okrId: oldOkrRoute.useParams().okrId }} replace />;
  },
});

export const okrsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/okrs',
  validateSearch: validateOkrsSearch,
  component: ifOn('okrs', OkrsPage),
});

export const okrRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/okrs/$okrId',
  component: ifOn('okrs', OkrPage),
});

export const pointInTimeRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/admin/point-in-time',
  validateSearch: validatePointInTimeSearch,
  component: PointInTimePage,
});

export const positionsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/positions',
  validateSearch: validatePositionsSearch,
  component: ifOn('positions', PositionsPage),
});

export const positionRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/positions/$positionId',
  component: ifOn('positions', PositionPage),
});

export const trainingsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/trainings',
  validateSearch: validateTrainingsSearch,
  component: ifOn('trainings', TrainingsPage),
});

export const trainingRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/trainings/$trainingId',
  component: ifOn('trainings', TrainingPage),
});

/** Links from before these pages moved. */
const oldRoutes = ([['/changes', '/admin/changes'], ['/point-in-time', '/admin/point-in-time'], ['/retention', '/admin/settings'], ['/access', '/admin/access'], ['/rbac', '/admin/rbac'], ['/timeline', '/deadlines']] as const).map(([path, to]) =>
  createRoute({
    getParentRoute: () => rootRoute,
    path,
    beforeLoad: ({ location }) => {
      throw redirect({ to, search: path === '/retention' ? { tab: 'retention' } : location.search, replace: true });
    },
  }),
);

const routeTree = rootRoute.addChildren([
  loginRoute,
  careersRoute,
  careerJobRoute,
  ...oldRoutes,
  appRoute.addChildren([indexRoute, peopleRoute, personRoute, orgUnitsRoute, orgUnitRoute, locationsRoute, jobTitlesRoute, deadlinesRoute, growthTalksRoute, growthTalkRoute, changesRoute, accessTokensRoute, connectRoute, accessRoute, rbacRoute, settingsRoute, goalsRoute, oldOkrRoute, okrsRoute, okrRoute, positionsRoute, positionRoute, trainingsRoute, trainingRoute, pointInTimeRoute]),
]);

export const router = createRouter({
  routeTree,
  scrollRestoration: true,
  defaultPreload: 'intent',
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

export function AppRouter() {
  return <RouterProvider router={router} />;
}
