const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const base=path.join(__dirname,'../app/src/main/java/cn/wificlear/app');
const s=fs.readFileSync(path.join(base,'SurveyActivity.java'),'utf8'),g=fs.readFileSync(path.join(base,'SurveyOverlayRenderer.java'),'utf8');
let count=0;function t(name,fn){fn();count++;}
t('distance policy is really used',()=>assert(s.includes('new SurveyTrack(250,.3f)')));
t('automatic calibration uses real tracked horizontal plane',()=>{assert(s.includes('p.createAnchor(p.getCenterPose())'));assert(s.includes('p.getTrackingState()!=TrackingState.TRACKING'));assert(s.includes('p.getType()!=Plane.Type.HORIZONTAL_UPWARD_FACING'));});
t('stable plane unique frame gate is used',()=>assert(s.includes('autoGate.update(now,f.getTimestamp(),tracking,p)')));
t('real camera projection and view matrices',()=>{assert(s.includes('camera.getProjectionMatrix(projection'));assert(s.includes('camera.getViewMatrix(viewMatrix'));});
t('plane polygon and world transform used',()=>{assert(g.includes('p.getPolygon().duplicate()'));assert(g.includes('p.getCenterPose().toMatrix'));assert(g.includes('SurveyGeometry.grid(polygon'));assert(!g.includes('Math.random'));});
t('route local points transformed through actual anchor',()=>{assert(s.includes('anchor.getPose().toMatrix(anchorMatrix'));assert(s.includes('overlay.drawTrack(routeMatrix'));});
t('trace bounds and segment breaks',()=>{assert(g.includes('points.size() - 180'));assert(g.includes('previous.optInt("segment") == p.optInt("segment")'));});
t('real camera is full viewport with inset-aware overlays',()=>{assert(s.includes('root.addView(gl,new FrameLayout.LayoutParams(-1,-1))'));assert(s.includes('getSystemWindowInsetTop()'));assert(s.includes('getSystemWindowInsetBottom()'));});
t('no automatic sampling or synthetic positions in calibration',()=>{const a=s.slice(s.indexOf('private void calibrated('),s.indexOf('private void updateCard'));assert(!a.includes('startRequested=true'));assert(!a.includes('running=true'));assert(a.includes('anchor=next'));});
t('pause clears renderer-written state after join',()=>{const a=s.slice(s.indexOf('private void pauseAR()'),s.indexOf('private void disposeSession()'));assert(a.indexOf('gl.onPause()')<a.indexOf('frameReady=false'));assert(a.indexOf('track.pause()')<a.indexOf('gl.onPause()'));});
t('report names actual sampling policy and no throughput confusion',()=>{assert(s.includes('sampleSpacingMetres'));assert(s.includes('distance / BSSID change'));assert(s.includes('L10n.s(R.string.sv_rate_label)'));assert.equal(require('./native-strings.cjs').zh().sv_rate_label,'协商速率 · 非测速');});
t('calibration feedback posted immediately',()=>{assert(s.includes('status.setText(L10n.s(R.string.sv_calibrated));controls();'));assert.equal(require('./native-strings.cjs').zh().sv_calibrated,'成功校准 · 点击开始测试');});
console.log(`AR_PARITY_GUARD_TESTS_OK ${count}/${count}`);
