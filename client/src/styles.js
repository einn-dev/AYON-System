/* Every stylesheet of the app, loaded once, up front, in this exact order.
   Each role's pages are downloaded only when needed (see App.js), but their styles stay
   here in one file so the order never changes between roles. A CSS file that a later
   one overrides must stay above it. Add a new stylesheet here too. */
import './components/PasswordPages.css';
import './components/AuthBackdrop.css';
import './pages/AuthPages.css';
import './pages/RegisterPage.css';
import './pages/AuthSlider.css';
import './pages/AuthMotion.css';
import './components/Signature.css';
import './components/FormToast.css';
import './components/ProposalFiles.css';
import './components/OriginalForm.css';
import './components/GrantForms.css';
import './components/TerminalReport.css';
import './components/Pager.css';
import './components/Layout.css';
import './components/Account.css';
import './components/OfficeNotifications.css';
import './components/AppMotion.css';
import './components/ProfilePage.css';
import './components/Announcements.css';
import './components/ProposalTracker.css';
import './components/TopBar.css';
import './components/NotificationBell.css';
import './pages/dashboards/External.css';
import './components/Resubmit.css';
import './components/WelcomeBanner.css';
import './components/ProposalStats.css';
import './pages/dashboards/Reports.css';
import './pages/LandingPage.css';
import './pages/LegalPages.css';
import './pages/dashboards/AdminModule.css';
import './pages/dashboards/ProposalOversight.css';
import './pages/dashboards/AdminOverview.css';
import './pages/dashboards/AdminCatalog.css';
import './components/FocusRing.css';   // keep last: the keyboard focus outline