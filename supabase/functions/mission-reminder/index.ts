// 1분 단위 DB 예약 실행 전용. 실제 미수령 기기와 발송 선점은 DB에서 확인한다.
import webpush from 'npm:web-push@3.6.7';

const url = Deno.env.get('SUPABASE_URL') || '';
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
async function rpc(name, body, callerKey = key) {
    const res = await fetch(url + '/rest/v1/rpc/' + name, {
        method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + callerKey, 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    if (!res.ok) throw new Error('알림 작업 처리 실패 (' + res.status + ')');
    return res.json();
}

Deno.serve(async req => {
    if (req.method !== 'POST') return new Response(null, { status: 405 });
    const caller = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
    try {
        const claims = JSON.parse(atob(caller.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
        if (!key || claims.role !== 'service_role') return new Response(null, { status: 401 });
    } catch { return new Response(null, { status: 401 }); }
    try {
        const { dryRun = false } = await req.json();
        // Gateway의 JWT 검증에 더해, 호출자의 토큰으로 서비스 전용 RPC 권한을 확인한다.
        const cfg = await rpc('mission_reminder_jobs', { p_dry_run: dryRun === true }, caller);
        if (dryRun === true) return Response.json({ dryRun: true, eligibleDevices: cfg.jobs.length });
        let sent = 0, failed = 0;
        if (cfg.jobs.length) webpush.setVapidDetails(cfg.subject, cfg.vapidPublic, cfg.vapidPrivate);
        for (const job of cfg.jobs) {
            if (!await rpc('mission_reminder_confirm', { p_lease: job.lease })) {
                await rpc('mission_reminder_finish', { p_lease: job.lease, p_status: 'retry' });
                continue;
            }
            let status = 'sent';
            try {
                await webpush.sendNotification({ endpoint: job.endpoint, keys: { p256dh: job.p256dh, auth: job.auth } },
                    JSON.stringify({ title: '🎯 라운드 미션을 받아 주세요',
                        body: job.name + '님, ' + job.round + '차 티타임이 다가옵니다. 미션 탭에서 오늘의 미션을 받아 주세요.\n' + job.schedule,
                        tag: 'mission-' + job.round, url: './' }),
                    { TTL: Math.max(1, Math.floor((Date.parse(job.tee) - Date.now()) / 1000)), timeout: 8000 });
                sent++;
            } catch (err) {
                status = err.statusCode === 404 || err.statusCode === 410 ? 'expired' : 'retry';
                if (status === 'retry') failed++;
                console.error('미션 알림 발송 실패', status, err.statusCode || 'network');
            }
            await rpc('mission_reminder_finish', { p_lease: job.lease, p_status: status });
        }
        return Response.json({ sent, failed });
    } catch {
        console.error('미션 알림 작업 처리 실패');
        return Response.json({ error: '미션 알림 작업 처리 실패' }, { status: 500 });
    }
});
