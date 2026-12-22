import React from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { getToken, homeFor, roleOf } from '../api';
export default function NotFound(){
 const nav=useNavigate(),loc=useLocation(),home=getToken()?homeFor(roleOf()):'/login';
 return <section className="card barid-not-found"><img src="/barid-logo-nav.png" alt="Barid-IN"/><div className="barid-error-code" aria-hidden="true">404</div><h1>404 - page not found ERROR</h1><p>The page you are looking for does not exist or is currently unavailable.</p><div className="mail-actions"><Link className="btn primary" to={home}>Go to Dashboard</Link><button className="btn" onClick={()=>loc.key!=='default'&&window.history.state?.idx>0?nav(-1):nav(home,{replace:true})}>Go Back</button></div></section>;
}
