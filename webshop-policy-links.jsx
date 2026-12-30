import {useEffect,useState} from 'react';
import {policyLinks} from './webshop-policy-links.js';
export function PolicyLinks({configuration=window.WSConsent?.configuration(),preview=false,short=false}) {
  const [lang,setLang]=useState(()=>window.WSI18n.getLang());
  useEffect(()=>window.WSI18n.onChange(setLang),[]);
  const base=(import.meta.env.BASE_URL||'/').replace(/\/?$/,'/');
  const published=typeof __WS_PUBLIC_POLICIES__!=='undefined'&&__WS_PUBLIC_POLICIES__;
  const links=policyLinks(lang,configuration,base,preview,published),t=k=>window.WSI18n.t('cookies.'+k);
  const privacy=t(short?'privacyShort':'privacyPolicy'),cookies=t(short?'cookieShort':'cookiePolicy');
  return <span className="ws-policy-links">
    {links.privacyUrl&&<a href={links.privacyUrl} target="_blank" rel="noopener noreferrer" aria-label={privacy+' — '+t('newTab')}>{privacy}</a>}
    {' '}
    {links.cookiesUrl&&<a href={links.cookiesUrl} target="_blank" rel="noopener noreferrer" aria-label={cookies+' — '+t('newTab')}>{cookies}</a>}
  </span>;
}
