import React, { Component } from 'react';
import { Link, Redirect, Route, Switch, withRouter } from 'react-router-dom';
import { getAuth, onAuthStateChanged } from 'firebase/auth';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faHome } from '@fortawesome/free-solid-svg-icons';

import Blog from './Blog';
import EditPost from './EditPost';
import Countries from './Countries';
import CountryDetail from './CountryDetail';
import Flights from './Flights';
import Course from './Course';
import { definition } from '../lib/CourseModel';
import Footer from '../components/Footer';
import Aurora from '../components/Aurora';
// import GalaxyFlight from '../components/GalaxyFlight';
import Home from './Home';
import Login from './Login';
import Menu from '../components/Menu';
import NoMatch from '../components/NoMatch';
// import Starscape from '../components/Starscape';
import Post from './Post';
import Projects from './Projects';
import ProjectDetail from './ProjectDetail';
import EditProject from './EditProject';

// The "night horizon" version of the site: a pre-rendered film as the
// backdrop. It is loaded on demand, so it adds nothing to the main bundle,
// and falls back to the aurora if the chunk cannot be fetched.
const NightHorizon = React.lazy(() => import('../night/NightHorizon').catch(() => {
  setNightPending(false);
  return { default: Aurora };
}));
const NIGHT_KEY = 'nightHorizon';

// Keeps the page content out of sight (see html.night-pending in index.css)
// until the night horizon chunk has mounted and taken over the layout.
const setNightPending = (pending) => document.documentElement.classList.toggle('night-pending', pending);

// Only the logged-in user can switch the night horizon on. The choice is
// remembered in localStorage, but it only takes effect while logged in, so
// everyone else (visitors and bots alike) always gets the classic sky and
// never fetches the film.
const readNightPref = () => {
  try {
    return localStorage.getItem(NIGHT_KEY) === '1';
  } catch (e) {
    return false;
  }
};

class Index extends Component {

  constructor(props) {
    super(props);
    this.state = {
      authed: false,
      authKnown: false, // false until Firebase has reported whether someone is logged in
      clickCount: 0,
      nightPref: readNightPref(),
      timeout: null
    }
    // the choice may apply: keep the content hidden until the login state is known
    if (this.state.nightPref) setNightPending(true);

    this.navigateLogin = this.navigateLogin.bind(this);
  }

  componentDidMount = () => {
    const auth = getAuth();
    onAuthStateChanged(auth, (user) => {
      // hide the content while the night horizon loads after logging in, and
      // reveal it again if it turns out nobody is logged in
      const showingNight = this.state.authed && this.state.nightPref;
      if (!showingNight) setNightPending(!!user && this.state.nightPref);
      if (user) {
        this.setState({
          authed: true,
          authKnown: true,
          user: user
        })
      } else {
        this.setState({
          authed: false,
          authKnown: true
        })
      }
    });
  }

  toggleNight = () => {
    if (!this.state.authed) return;
    const night = !this.state.nightPref;
    try {
      localStorage.setItem(NIGHT_KEY, night ? '1' : '0');
    } catch (e) {
      // storage unavailable: the choice lasts until the page is reloaded
    }
    setNightPending(night);
    this.setState({ nightPref: night });
  }

  navigateLogin () {
    // Note: a little easter egg to navigate to login page in order to
    // avoid polluting UI with elements irrelevant to the user
    if (this.state.timeout) clearTimeout(this.state.timeout);
    if (!this.state.authed) {
      const clickCount = this.state.clickCount + 1;
      if (clickCount >= 5) {
        this.setState({
          clickCount: 0,
          timeout: null
        });
        this.props.history.push('/login')
      } else {
        this.setState({
          clickCount,
          timeout: setTimeout(() => {
            this.setState({
              clickCount: 0,
              timeout: null
            })
          }, 500)
        });
      }
    }
  }

  render = () => {
    const defaultCourse = Object.keys(definition).find(key => definition[key].default);
    const night = this.state.authed && this.state.nightPref;
    // no backdrop for the moment it takes to learn whether the night horizon applies
    const undecided = this.state.nightPref && !this.state.authKnown;
    return (
      <React.Fragment>
        {night
          ? <React.Suspense fallback={null}><NightHorizon /></React.Suspense>
          : (undecided ? null : <Aurora />)}
        <div className='container' onClick={this.navigateLogin}>
          <div className='navigation'>
            <Link className='home-link' to='/'>
              <FontAwesomeIcon icon={faHome} className='responsive-placeholder' />
              <h1>Ondrej Bures</h1>
            </Link>
            <Menu authed={this.state.authed} user={this.state.user} />
          </div>
          <div className='content'>
            <Switch>
              <Route exact path={this.props.match.path} component={Home} />
              <Route exact path='/countries' render={(props) => <Countries {...props} authed={this.state.authed}/>} />
              <Route exact path='/countries/:country' render={(props) => <CountryDetail {...props} authed={this.state.authed}/>} />
              <Route exact path='/course' render={() => <Redirect to={`/course/${defaultCourse}`} />} />
              <Route exact path='/course/:language' render={(props) => <Course {...props} authed={this.state.authed}/>} />
              <Route exact path='/course/:language/practice' render={(props) => <Course {...props} authed={this.state.authed}/>} />
              <Route exact path='/flights' render={(props) => <Flights {...props} authed={this.state.authed}/>} />
              <Route exact path='/blog' render={(props) => <Blog {...props} authed={this.state.authed}/>} />
              <Route exact path='/blog/:post' render={(props) => <Post {...props} authed={this.state.authed}/>} />
              <Route exact path='/blog/:post/edit' render={(props) => <EditPost {...props} authed={this.state.authed}/>} />
              <Route exact path='/projects' render={(props) => <Projects {...props} authed={this.state.authed}/>} />
              <Route exact path='/projects/:project' render={(props) => <ProjectDetail {...props} authed={this.state.authed}/>} />
              <Route exact path='/projects/:project/edit' render={(props) => <EditProject {...props} authed={this.state.authed}/>} />
              <Route exact path='/login' component={Login} />
              <Route component={NoMatch} />
            </Switch>
          </div>
          <Footer authed={this.state.authed} night={night} onToggleNight={this.state.authed ? this.toggleNight : undefined} />
        </div>
      </React.Fragment>
    )
  }
}

export default withRouter(Index);
