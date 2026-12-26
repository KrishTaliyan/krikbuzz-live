import { Route, Routes } from 'react-router';
import RequireAuth from './components/RequireAuth.jsx';
import AppLayout from './layouts/AppLayout.jsx';
import MatchLayout from './layouts/MatchLayout.jsx';
import FanZonePage from './pages/FanZonePage.jsx';
import HomePage from './pages/HomePage.jsx';
import LeaderboardPage from './pages/LeaderboardPage.jsx';
import LiveMatchPage from './pages/LiveMatchPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import PredictionsPage from './pages/PredictionsPage.jsx';
import ProfilePage from './pages/ProfilePage.jsx';
import SignupPage from './pages/SignupPage.jsx';

export default function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<HomePage />} />
        {/* The match pages share one live connection (MatchLayout), so moving between them is instant. */}
        <Route path="match/:matchId" element={<MatchLayout />}>
          <Route index element={<LiveMatchPage />} />
          <Route path="predict" element={<PredictionsPage />} />
          <Route path="leaderboard" element={<LeaderboardPage />} />
          <Route path="fans" element={<FanZonePage />} />
        </Route>
        <Route path="login" element={<LoginPage />} />
        <Route path="signup" element={<SignupPage />} />
        <Route
          path="profile"
          element={
            <RequireAuth>
              <ProfilePage />
            </RequireAuth>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
