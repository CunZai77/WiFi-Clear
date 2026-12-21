'use strict';
'require view';

return view.extend({
    render: function() {
        const frame = E('iframe', {
            title: 'WiFi 明白',
            src: '/luci-static/resources/wificlear/index.html',
            style: 'position:fixed;inset:0;width:100%;height:100%;border:0;background:white;z-index:2147483000'
        });
        document.body.appendChild(frame);
        return E('a', { href: L.url('admin','status','overview') }, '返回 LuCI');
    },
    handleSaveApply: null,
    handleSave: null,
    handleReset: null
});
