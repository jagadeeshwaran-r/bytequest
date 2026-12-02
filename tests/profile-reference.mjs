import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {profileMetrics} from "../dist/profile-extras.js";
import {profileMarkup} from "../dist/profile-view.js";

const html=profileMarkup({
 profile:{public_id:"fixture",username:"learner",display_name:"Learner",discoverable:true},
 isOwn:true,followers:1,following:1,ranking:{rank:2,points:250},
 stats:{solved:22,total:31,streak:4,days:["2026-11-17"],serverDay:"2026-11-17"},
 insights:{recentSolves:[{problemId:"two-sum",title:"Two Sum",difficulty:"Easy",solvedAt:"2026-11-17T10:00:00Z"}],skills:[],languages:[]}
},{catalogCount:31,catalog:[{id:"two-sum",title:"Two Sum"}]});
assert.ok(html.includes('calendar-heatmap-layout'));
assert.ok(html.includes('class="calendar-weekdays"'));
assert.ok(html.includes('class="calendar-key"'));
assert.ok(html.includes('class="calendar-legend-right"'));
assert.equal((html.match(/class="calendar-month"/g)||[]).length,12);
assert.ok(html.indexOf('profile-calendar-section')<html.indexOf('recent-solves'));
const metrics=profileMetrics({solved:22,total:31,streak:4},250,31);
assert.ok(!metrics.includes('streak-flame'),"Remove the flame graphic, not just conceal it");
assert.ok(metrics.includes('class="streak-count is-burning"'),"Retain number shimmer without an SVG");
assert.ok(!metrics.includes('streak-milestones'),"Remove locked/current streak milestone placeholders");
assert.ok(metrics.includes('22<small> / 31</small>'),"No score data changes");
assert.ok(metrics.includes('250'),"Points remain actual");
const css=readFileSync("dist/profile-reference.css","utf8");
const page=readFileSync("dist/community.html","utf8");
assert.ok(page.includes('profile-reference.css?v=1'));
assert.ok(page.indexOf('profile-reference.css')>page.indexOf('profile-rewards.css'),"Final rules override older metric alignments");
assert.ok(css.includes('grid-template-rows:18px 62px minmax(32px,auto)'),"Equal label, number and caption rows");
assert.ok(css.includes('justify-content:flex-end!important'),"Numbers and units align on the right");
assert.ok(css.includes('text-align:right!important'),"Right align labels, numbers and captions");
assert.ok(css.includes('font-variant-numeric:tabular-nums lining-nums'),"Uniform tabular digits");
assert.ok(css.includes('grid-template-columns:repeat(12,minmax(0,1fr))'),"Preserve one-row annual heatmap");
assert.ok(css.includes('background:var(--surface)!important'),"Use the existing ByteQuest theme instead of copying white-only template");
assert.ok(css.includes('#profileAnalytics .dashboard-chart'),"Bring solving rhythm in line with profile style");
assert.ok(css.includes('.recent-solves li a'),"Keep recently-solved rows consistent");
assert.ok(css.includes('@media(max-width:650px)')&&css.includes('prefers-reduced-motion'));
console.log("PASS: reference-aligned theme, uniform right metrics, no flame icon, heatmap legend, recent list and rhythm chart.");

const compactCss=readFileSync('dist/profile-streak-awards.css','utf8');
const renderer=readFileSync('dist/profile-view.js','utf8');
assert.ok(renderer.lastIndexOf('earnedStreakBadgesMarkup(r.stats.days,r.stats.serverDay)')<renderer.indexOf('<section class="profile-calendar-section">'),'Earned badges belong inside the summary before the calendar');
assert.ok(!renderer.includes('<span class="eyebrow">PROFILE</span>'));
assert.ok(compactCss.includes('metric-caption.is-adjusted'),'Keep adjusted streak disclosure visible');
assert.ok(compactCss.includes('grid-template-rows:16px auto auto!important'));
assert.ok(readFileSync('dist/streak-awards.js','utf8').includes('>PROSOLVER</textPath>'));

// Final alignment overrides must load after the previous right-aligned layout.
assert.ok(page.includes('compact-profile=2&amp;alignment=1'));
assert.ok(compactCss.includes('--profile-section-inset:18px'));
assert.ok(compactCss.includes('justify-items:start!important;align-items:start!important;text-align:left!important'));
assert.ok(compactCss.includes('justify-content:flex-start!important;align-items:baseline!important;text-align:left!important'));
assert.ok(compactCss.includes('justify-self:start!important;justify-content:flex-start!important'));
assert.ok(compactCss.includes('padding-inline:var(--profile-section-inset)!important'));
assert.ok(compactCss.includes('--profile-section-inset:12px'));

const unified=readFileSync('dist/profile-unified.css','utf8');
assert.ok(page.indexOf('profile-unified.css?v=1')>page.indexOf('premium-ui-polish.css'));
assert.ok(unified.includes('max-width:1320px!important;width:100%;box-sizing:border-box;padding-inline:24px!important'),'Profile matches the main catalog width and desktop gutters');
assert.ok(unified.includes('width:100%;max-width:none;margin:0 auto!important'),'Remove the extra nested width cap');
assert.ok(unified.includes('grid-template-columns:minmax(0,2fr) minmax(0,3fr)'));
assert.ok(unified.includes('@media(max-width:900px)'));
assert.ok(renderer.includes('class="profile-summary-grid"'));
assert.ok(renderer.includes('class="profile-bottom-grid"'));
assert.ok(readFileSync('dist/community.js','utf8').includes("querySelector('.profile-bottom-grid').insertAdjacentHTML('beforeend',analyticsMarkup)"));

assert.ok(unified.includes('grid-template-columns:minmax(0,1fr) auto auto auto;align-items:center!important'));
assert.ok(unified.includes('#graphRange{grid-column:4;grid-row:1;justify-self:end}'));
assert.ok(unified.includes('.rhythm-advanced{grid-column:2;grid-row:1;justify-self:end;width:auto}'));
assert.ok(unified.includes('.chart-filters{display:contents!important}'));
assert.ok(unified.includes('padding-inline:16px!important'),'Retain mobile gutters');
assert.ok(page.includes('profile-unified.css?v=1&amp;polish=1&amp;spacing=1'));
console.log('PASS: consistent profile gutters and stable chart heading alignment.');

assert.ok(!html.includes('Accepted solve days · UTC'),'Remove redundant calendar subtitle');
assert.ok(!html.includes('Streaks count consecutive UTC days with accepted solves.'),'Remove redundant footer');
assert.ok(html.includes('id="profileCalendarRange" hidden'),'Retain internal date-range refresh target without visual clutter');
assert.ok(html.includes('id="profileCalendarActivity" title="Accepted solve days (UTC)"'),'Preserve activity count and UTC explanation');
assert.ok(html.includes('aria-label="Choose solving calendar year"'),'Year picker retains accessible name');
assert.ok(html.includes('calendar-key-idle')&&html.includes('calendar-key-active'),'Keep activity legend');
assert.ok(page.includes('spacing=1&amp;calendar-minimal=1'));
console.log('PASS: minimal calendar captions and preserved year navigation.');

assert.ok(unified.includes('padding:16px!important;margin:0!important'));
assert.ok(unified.includes('grid-column:3;grid-row:1;justify-self:end;display:block'));
assert.ok(unified.includes('.comparison-controls:has(.friend-picker[open])'));
assert.ok(unified.includes('grid-column:1/-1;grid-row:3;justify-self:stretch'));
assert.ok(unified.includes('grid-template-columns:minmax(0,1fr) auto;gap:6px!important'));
const compactAnalytics=JSON.parse(readFileSync('dist/profile-analytics.js','utf8').split('export const analyticsMarkup=')[1].trim().slice(0,-1));
assert.ok(compactAnalytics.indexOf('class="comparison-controls"')<compactAnalytics.indexOf('id="graphLegend"'));
assert.ok(compactAnalytics.includes('viewBox="0 0 900 175"'));
const compactDashboard=readFileSync('dist/dashboard.js','utf8');
assert.ok(compactDashboard.includes("plotH=$('graphRange')?125:175"));
assert.ok(compactDashboard.includes("chart.setAttribute('viewBox','0 0 '+w+' '+chartHeight)"));
assert.ok(page.includes('calendar-minimal=1&amp;density=1'));
console.log('PASS: compact profile layout, header comparison controls and chart dimensions.');
