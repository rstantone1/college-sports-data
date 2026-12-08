import { Link } from 'react-router-dom';
import { Back } from '../components/Shell';

// Plain-language terms and privacy pages, plus the page shown for an address that doesn't exist.
export function TermsPage() {
  return (
    <>
      <Back />
      <h1>Terms of use</h1>
      <div className="grid legal" style={{ maxWidth: 760 }}>
        <div className="panel">
          <h3>What this site is</h3>
          <p>Ratings, win chances, playoff and tournament odds, and stat pages for college sports. Every number here is an estimate made by a computer model from box scores and schedules. Estimates are often wrong. They are here for information and fun.</p>
        </div>
        <div className="panel">
          <h3>Not betting advice</h3>
          <p>Nothing on this site is advice to place a bet, and we do not take bets. Where we show a betting line next to our own number, it is there for comparison. If you bet, you do so at your own risk, and only where it is legal for you and you are old enough.</p>
          <p>If gambling stops being fun, call 1-800-GAMBLER or visit <a href="https://www.ncpgambling.org/help-treatment/" target="_blank" rel="noreferrer">the National Council on Problem Gambling</a>.</p>
        </div>
        <div className="panel">
          <h3>Not official, not affiliated</h3>
          <p>This site is independent. It is not affiliated with, endorsed by or sponsored by the NCAA, the College Football Playoff, the NFL, any conference, any school or any media company. Team names, logos and marks belong to their owners and are used here only to identify the teams.</p>
          <p>The "Who's out?" pages are a what-if tool. They are not injury reports and do not say who will or will not play.</p>
        </div>
        <div className="panel">
          <h3>No guarantees</h3>
          <p>The site is provided as it is. Scores, stats and schedules come from public feeds and can be late or wrong. We are not responsible for decisions made using anything shown here.</p>
        </div>
        <div className="panel">
          <h3>Sharing</h3>
          <p>You are welcome to share the pictures the site makes for you. Please leave the site address on them.</p>
        </div>
      </div>
    </>
  );
}

export function PrivacyPage() {
  return (
    <>
      <Back />
      <h1>Privacy</h1>
      <div className="grid legal" style={{ maxWidth: 760 }}>
        <div className="panel">
          <h3>The short version</h3>
          <p>There are no accounts and no sign-in. We do not ask for your name, email or location, and we do not run advertising trackers.</p>
        </div>
        <div className="panel">
          <h3>What stays on your device</h3>
          <p>The teams you follow, your Top 25 ballot, your playoff picks and a short-lived copy of recent data are saved in your own browser so the site opens quickly. They never leave your device. Clearing your browser's site data removes them.</p>
        </div>
        <div className="panel">
          <h3>What other companies can see</h3>
          <p>Like any website, the companies that host this one receive your IP address and browser type when pages and data load. That is our web host, our database host, and ESPN's servers, which supply team logos and some live scores. We do not combine that into a profile of you.</p>
        </div>
        <div className="panel">
          <h3>Changes</h3>
          <p>If we add accounts, alerts or measurement later, this page will say so before it happens.</p>
        </div>
      </div>
    </>
  );
}

export function NotFound() {
  return (
    <div className="nf">
      <h1>That page isn't here</h1>
      <p>The address may be mistyped, or the page may have moved.</p>
      <div className="nf-links">
        <Link className="po-btn" to="/">Go to the home page</Link>
        <Link className="po-sharebtn" to="/scores">Today's scores</Link>
      </div>
    </div>
  );
}
