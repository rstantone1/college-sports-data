import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow/700.css';
import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/barlow-condensed/800.css';
import './styles.css';
import { Shell } from './components/Shell';
import { RatingsPage } from './pages/Ratings';
import { TeamPage } from './pages/Team';
import { GamePage } from './pages/Game';
import { MatchupPage } from './pages/Matchup';
import { TodayPage } from './pages/Today';
import { HomePage } from './pages/Home';
import { SportHub } from './pages/SportHub';
import { AllScoresPage } from './pages/AllScores';
import { SchoolPage } from './pages/School';
import { RecordPage } from './pages/Record';
import { BallotPage } from './pages/Ballot';
import { ConferencePage } from './pages/Conference';
import { AboutPage } from './pages/About';
import { BracketPage, BracketTeamPage } from './pages/Bracket';
import { TransfersPage } from './pages/Transfers';
import { PortalTeamPage } from './pages/Portal';
import { TonightPage } from './pages/Tonight';
import { LeadersPage } from './pages/Leaders';
import { LineupPage } from './pages/Lineup';
import { TermsPage, PrivacyPage, NotFound } from './pages/Legal';
import { DraftPage } from './pages/Draft';
import { PlayerPage } from './pages/Player';
import { BetsPage } from './pages/Bets';
import { PlayoffPage } from './pages/Playoff';
import { PlayoffTeamPage } from './pages/PlayoffTeam';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Shell><HomePage /></Shell>} />
        <Route path="/record" element={<Shell><RecordPage /></Shell>} />
        <Route path="/bets" element={<Shell><BetsPage /></Shell>} />
        <Route path="/school/:espnId" element={<Shell><SchoolPage /></Shell>} />
        <Route path="/about" element={<Shell><AboutPage /></Shell>} />
        <Route path="/tonight" element={<Shell><TonightPage /></Shell>} />
        <Route path="/scores" element={<Shell><AllScoresPage /></Shell>} />
        <Route path="/:sport/:season" element={<Shell><SportHub /></Shell>} />
        <Route path="/:sport/:season/rankings" element={<Shell><RatingsPage /></Shell>} />
        <Route path="/:sport/:season/stats" element={<Shell><LeadersPage /></Shell>} />
        <Route path="/:sport/:season/today" element={<Shell><TodayPage /></Shell>} />
        <Route path="/:sport/:season/scores" element={<Shell><TodayPage /></Shell>} />
        <Route path="/:sport/:season/matchup" element={<Shell><MatchupPage /></Shell>} />
        <Route path="/:sport/:season/ballot" element={<Shell><BallotPage /></Shell>} />
        <Route path="/:sport/:season/tournament" element={<Shell><BracketPage /></Shell>} />
        <Route path="/:sport/:season/tournament/:teamId" element={<Shell><BracketTeamPage /></Shell>} />
        <Route path="/:sport/:season/playoff" element={<Shell><PlayoffPage /></Shell>} />
        <Route path="/:sport/:season/playoff/:teamId" element={<Shell><PlayoffTeamPage /></Shell>} />
        <Route path="/:sport/:season/transfers" element={<Shell><TransfersPage /></Shell>} />
        <Route path="/:sport/:season/transfers/:teamId" element={<Shell><PortalTeamPage /></Shell>} />
        <Route path="/:sport/:season/leaders" element={<Shell><LeadersPage /></Shell>} />
        <Route path="/:sport/:season/team/:teamId" element={<Shell><TeamPage /></Shell>} />
        <Route path="/:sport/:season/team/:teamId/lineup" element={<Shell><LineupPage /></Shell>} />
        <Route path="/:sport/:season/player/:playerId" element={<Shell><PlayerPage /></Shell>} />
        <Route path="/:sport/:season/draft" element={<Shell><DraftPage /></Shell>} />
        <Route path="/:sport/:season/game/:gameId" element={<Shell><GamePage /></Shell>} />
        <Route path="/:sport/:season/conf/:confId" element={<Shell><ConferencePage /></Shell>} />
        <Route path="/terms" element={<Shell><TermsPage /></Shell>} />
        <Route path="/privacy" element={<Shell><PrivacyPage /></Shell>} />
        <Route path="*" element={<Shell><NotFound /></Shell>} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
