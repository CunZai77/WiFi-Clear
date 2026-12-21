-- Read-only LuCI diagnostics. Router addresses and device names stay inside the session.
local ubus = require "ubus"
local json = require "luci.jsonc"
local ip = require "luci.ip"
local nixio = require "nixio"
local fs = require "nixio.fs"
local bus = assert(ubus.connect())
local function call(object, method, args)
    local result = bus:call(object, method, args or {})
    return type(result) == "table" and result or {}
end

local function authorized(sid, token)
    if type(sid) ~= "string" or #sid ~= 32 or not sid:match("^%x+$") or sid == string.rep("0",32)
        or type(token) ~= "string" or #token < 16 then return false end
    local user = call("session", "get", {ubus_rpc_session=sid, keys={"username","token"}}).values
    return user and user.username == "root" and user.token == token and
        call("session","access",{ubus_rpc_session=sid,scope="uci",object="network",["function"]="write"}).access == true
end

local function read(path)
    local file = io.open(path)
    if not file then return "" end
    local content = file:read(131072) or ""
    file:close()
    return content
end

local function now()
    local sec, usec = nixio.gettimeofday()
    return sec + usec / 1000000
end

-- Use fixed executables and individual arguments. Bound both output and wall time.
local function run(seconds, args)
    if not fs.access(args[1],"x") then return "",127 end
    local input, output = assert(nixio.pipe())
    local pid = assert(nixio.fork())
    if pid == 0 then
        input:close()
        local null = nixio.open("/dev/null","w+")
        nixio.dup(null,nixio.stdin)
        nixio.dup(null,nixio.stderr)
        nixio.dup(output,nixio.stdout)
        output:close()
        null:close()
        nixio.exec(unpack(args))
        os.exit(127)
    end
    output:close()
    local data, endtime = "", now()+seconds
    local descriptors = {{fd=input,events=nixio.poll_flags("in","hup","err")}}
    local finished = false
    while #data < 65536 do
        local left = math.floor(1000*(endtime-now()))
        if left < 1 or (nixio.poll(descriptors,left) or 0)<=0 then break end
        local chunk = input:read(4096)
        if not chunk or chunk == "" then finished = true; break end
        data = data .. chunk
    end
    input:close()
    if not finished then nixio.kill(pid,9) end
    local _, reason, code = nixio.waitpid(pid)
    return data, finished and reason=="exited" and code or 124
end

local function ipv4(s)
    if type(s)~="string" then return false end
    local a,b,c,d=s:match("^(%d+)%.(%d+)%.(%d+)%.(%d+)$")
    if not a then return false end
    for _,n in ipairs({a,b,c,d}) do
        if #n>3 or tonumber(n)>255 or (#n>1 and n:sub(1,1)=="0") then return false end
    end
    return tonumber(a)>0 and tonumber(a)<224
end

local function host(s)
    assert(type(s)=="string" and #s<=253 and s:match("^[%w][%w%.%-]*$") and not s:find("..",1,true))
    return s
end

local function number(value, min, max)
    assert(type(value)=="number" and value%1==0 and value>=min and value<=max)
    return value
end

local function auth(enc)
    if type(enc)~="table" then return nil end
    if enc.enabled==false then return "Open" end
    local parts={}
    for _,v in ipairs(enc.wpa or {}) do parts[#parts+1]="WPA"..v end
    for _,v in ipairs(enc.authentication or {}) do parts[#parts+1]=v:upper() end
    if #parts>0 then return table.concat(parts,"/") end
    return enc.wep and "WEP" or nil
end

local function signal(v)
    if type(v)=="number" and v<0 and v>=-126 then return v end
end

local function rate(direction)
    local v=direction and direction.rate
    if type(v)=="number" and v>0 then return v/1000 end
end

local function devices()
    local names, rows = {}, {}
    for line in read("/tmp/dhcp.leases"):gmatch("[^\n]+") do
        local expires,mac,ip,name=line:match("^(%d+) (%S+) (%S+) (%S+)")
        if ip and ipv4(ip) and (tonumber(expires)==0 or tonumber(expires)>os.time()) then
            names[mac:lower()]={ip=ip,deviceName=name~="*" and name or nil}
        end
    end
    local seen={}
    for line in read("/proc/net/arp"):gmatch("[^\n]+") do
        local ip,flags,mac,dev=line:match("^(%S+)%s+%S+%s+(%S+)%s+(%S+)%s+%S+%s+(%S+)")
        if ipv4(ip) and flags=="0x2" and mac~="00:00:00:00:00:00" and #rows<512 then
            mac=mac:lower()
            local lease=names[mac] or {}
            rows[#rows+1]={ip=ip,mac=mac,observed=true,deviceName=lease.deviceName,service="ARP · "..dev}
            seen[mac]=true
        end
    end
    for mac,lease in pairs(names) do
        if not seen[mac] and #rows<512 then
            rows[#rows+1]={ip=lease.ip,mac=mac,observed=true,deviceName=lease.deviceName,service="DHCP"}
        end
    end
    return rows
end

local function snapshot()
    local lan=call("network.interface.lan","status")
    local wan=call("network.interface.wan","status")
    if not wan.up or not lan.up then
        for _,iface in ipairs(call("network.interface","dump").interface or {}) do
            if iface.up and iface.interface~="loopback" and iface["ipv4-address"] and iface["ipv4-address"][1] then
                for _,r in ipairs(iface.route or {}) do
                    if not wan.up and r.mask==0 and ipv4(r.nexthop) then wan=iface end
                end
                if not lan.up and iface.proto=="static" and iface.device=="br-lan" then lan=iface end
            end
        end
    end
    local res={model=read("/tmp/sysinfo/model"):match("[^\n]+") or "OpenWrt",
        lan=((lan["ipv4-address"] or {})[1] or {}).address, dns=wan["dns-server"] or {},
        wan=wan.up==true, radios={}, iperf=fs.access("/usr/bin/iperf3","x") or false,
        curl=fs.access("/usr/bin/curl","x") or false}
    for _,r in ipairs(wan.route or {}) do
        if r.mask==0 and ipv4(r.nexthop) then res.gateway=r.nexthop; break end
    end
    local interfaces=call("iwinfo","devices").devices or {}
    local names={}
    if #interfaces>0 then
        for _,d in ipairs(devices()) do names[d.mac]=d.deviceName end
    end
    table.sort(interfaces)
    for i,dev in ipairs(interfaces) do
        if i>48 then break end
        if dev:match("^[%w._%-]+$") then
            local info=call("iwinfo","info",{device=dev})
            local active=read("/sys/class/net/"..dev.."/operstate"):match("^%a+")~="down"
            if info.mode and (active or info.ssid) then
                local radio={dev=dev,ssid=info.ssid,bssid=info.bssid,mode=info.mode,
                    active=active,frequency=info.frequency,channel=info.channel,phy=info.hwmode,
                    width=tonumber((info.htmode or ""):match("%d+")),auth=auth(info.encryption),
                    txpower=info.txpower,clients={}}
                if active then
                    for _,c in ipairs(call("iwinfo","assoclist",{device=dev}).results or {}) do
                        if c.mac and #radio.clients<256 then
                            radio.clients[#radio.clients+1]={mac=c.mac:lower(),name=names[c.mac:lower()],rssi=signal(c.signal),
                                rxSpeed=rate(c.rx),txSpeed=rate(c.tx),seconds=c.connected_time}
                        end
                    end
                end
                res.radios[#res.radios+1]=radio
            end
        end
    end
    return res
end

local function scan(q)
    local dev=assert(q.dev)
    local found=false
    for _,v in ipairs(call("iwinfo","devices").devices or {}) do if v==dev then found=true end end
    assert(found)
    local rows=call("iwinfo","scan",{device=dev}).results
    if not rows then return {error="驱动未返回扫描结果，请稍后重试"} end
    local list={}
    for _,n in ipairs(rows) do
        if n.bssid and signal(n.signal) and (n.frequency or n.channel) and #list<512 then
            local name=auth(n.encryption)
            list[#list+1]={ssid=n.ssid or "",bssid=n.bssid:lower(),frequency=n.frequency,
                channel=n.channel,rssi=n.signal,capabilities=name=="Open" and "[ESS]" or name or "[WINDOWS-PROTECTED-UNKNOWN]"}
        end
    end
    return {networks=list}
end

local function ping(q)
    local target=host(q.target)
    local size=number(q.size or 32,16,1464)
    local wait=number(q.timeout or 1000,100,5000)
    local out,code=run(wait/1000+2,{"/bin/ping","-n","-c","1","-s",tostring(size),"-W",tostring(math.ceil(wait/1000)),target})
    local ms=tonumber(out:match("time[=<]([%d.]+)"))
    local ip=out:match("%(([%d.]+)%)") or out:match("from ([%d.]+)")
    return {ip=ip,ms=ms,bytes=size,sent=ip~=nil,status=code==0 and ms and ms<=wait and "ok" or ip and "timeout" or "error"}
end

local function trace(q)
    assert(ipv4(q.target))
    local result,code=run(19,{"/bin/traceroute","-n","-m","16","-q","1","-w","1",q.target})
    local rows={}
    for line in result:gmatch("[^\n]+") do
        local ttl,ip,ms=line:match("^%s*(%d+)%s+(%S+)%s*([%d.]*)")
        if ttl then
            rows[#rows+1]={ttl=tonumber(ttl),ip=ip,ms=tonumber(ms),
                status=ip=="*" and "timeout" or ip==q.target and "reached" or "hop"}
        end
    end
    if #rows==0 then return {error=code==127 and "未安装 traceroute" or "未获得路由跟踪结果"} end
    return {rows=rows}
end

local function dns(q)
    local out,code=run(6,{"/usr/bin/nslookup",host(q.target)})
    local addresses={}
    local answer=false
    for line in out:gmatch("[^\n]+") do
        if line:match("^Name:") then answer=true end
        local ip=line:match("^Address%s*%d*:%s+([:%x.]+)")
        if answer and ip then addresses[#addresses+1]=ip end
    end
    return {status=code==0 and #addresses>0 and "ok" or "error",addresses=addresses}
end

-- Compare canonical addresses so alternate IPv6 spellings still match.
local function address(value)
    if type(value)~="string" or #value>45 or not value:match("^[%x.:]+$") then return end
    local parsed=ip.new(value)
    if parsed and (parsed:is4() or parsed:is6()) then return tostring(parsed) end
end

local function geoText(value)
    if type(value)=="string" and #value<=192 and not value:find("%c") then
        return value:match("^%s*(%S.-)%s*$")
    end
end

local function locate(exit, lang)
    -- Policy routing can send a second "what is my IP" request out a different link.
    -- Only look up the address returned by ipify, never a caller-provided target.
    local languages={["zh-CN"]="zh-CN",["zh-TW"]="zh-CN",ja="ja",de="de",ru="ru"}
    local url="https://ipwho.is/"..exit.."?lang="..(languages[lang] or "en")..
        "&fields=success,ip,country,region,city,connection.isp"
    local raw,code=run(5,{"/usr/bin/curl","-q","-fsS","--max-time","4","--max-filesize","4096",url})
    if code~=0 or #raw>4096 then return end
    local geo=json.parse(raw)
    if type(geo)~="table" or geo.success~=true or address(geo.ip)~=exit then return end
    local parts,seen={},{}
    for _,key in ipairs({"country","region","city"}) do
        local value=geoText(geo[key])
        if value and not seen[value] then
            parts[#parts+1]=value
            seen[value]=true
        end
    end
    local isp=type(geo.connection)=="table" and geoText(geo.connection.isp) or nil
    return #parts>0 and table.concat(parts," · ") or nil,isp
end

local function publicIP(q)
    if not fs.access("/usr/bin/curl","x") then return {error="路由器未安装 curl"} end
    local out,code=run(10,{"/usr/bin/curl","-q","-fsS","--max-time","8","--max-filesize","128","https://api64.ipify.org"})
    local exit=code==0 and address(out:match("^%s*(%S+)%s*$"))
    if not exit then return {error="公网 IP 查询失败"} end
    local result={ip=exit,status="ok",source="ipify"}
    local ok,location,isp=pcall(locate,exit,q.lang)
    if ok and (location or isp) then
        result.location,result.isp,result.provider=location,isp,"ipwho.is"
    end
    return result
end

local function https(q)
    local url=q.url
    if not fs.access("/usr/bin/curl","x") then return {error="路由器未安装 curl"} end
    assert(type(url)=="string" and #url<=1024 and not url:find("[%s%c]") and
        (url.."/"):match("^https://[%w%.%-]+[:/]") and not url:match("^https://[^/]*@"))
    local bytes=number(q.mb or 1,1,64)*1048576
    local args={"/usr/bin/curl","-q","-gsS","--proto","=https","--connect-timeout","5","--max-time","16",
        "--max-filesize",tostring(bytes),"--range","0-"..(bytes-1),"-o","/dev/null","-w","%{http_code} %{size_download} %{time_total} %{time_starttransfer}",url}
    local raw,code=run(18,args)
    local http,length,t,first=raw:match("^(%d+) (%d+) ([%d.]+) ([%d.]+)")
    if not http then return {error="HTTPS 请求失败"} end
    http,length,t,first=tonumber(http),tonumber(length),tonumber(t),tonumber(first)
    local ok=http>=200 and http<300
    local status=ok and code==0 and "ok" or ok and length>0 and "partial" or "error"
    return {code=http,ms=t*1000,bytes=length,source=url:match("^https://([^/]+)"),status=status,
        redirectRefused=http>=300 and http<400,mbps=ok and t>first and length>0 and length*8/(t-first)/1000000 or nil}
end

local function lanSpeed(q)
    local ip=q.target
    assert(ipv4(ip) and (ip:match("^10%.") or ip:match("^192%.168%.") or ip:match("^172%.1[6-9]%.") or ip:match("^172%.2%d%.") or ip:match("^172%.3[01]%.")))
    local seconds=number(q.seconds,10,30)
    local args={"/usr/bin/iperf3","-c",ip,"-p",tostring(number(q.port,1,65535)),"-J","-t",tostring(seconds)}
    if q.down then args[#args+1]="-R" end
    local raw,code=run(seconds+5,args)
    local result=code==0 and json.parse(raw)
    local summary=result and result["end"] and result["end"].sum_received
    if not summary then return {error="请确认已安装 iperf3 并检查局域网服务端"} end
    return {status="ok",mbps=summary.bits_per_second/1000000,bytes=summary.bytes,ms=summary.seconds*1000}
end

local function tcp(q)
    assert(ipv4(q.target))
    local port=number(q.port,1,65535)
    local timeout=number(q.timeout or 1000,100,5000)
    local sock=assert(nixio.socket("inet","stream"))
    sock:setblocking(false)
    local start=now()
    local ok,err=sock:connect(q.target,port)
    local state="error"
    if ok then state="open"
    elseif err==nixio.const.EINPROGRESS then
        if (nixio.poll({{fd=sock,events=nixio.poll_flags("out","err")}},timeout) or 0)>0 then
            state=sock:getpeername() and "open" or "closed"
        else state="timeout" end
    end
    sock:close()
    return {ip=q.target,port=port,status=state,ms=(now()-start)*1000}
end

local handlers={snapshot=snapshot,scan=scan,devices=function() return {neighbors=devices()} end,
    ping=ping,trace=trace,dns=dns,download=https,ipquery=publicIP,speed=lanSpeed,tcp=tcp}
return {authorized=authorized, dispatch=function(q) return assert(handlers[q.action])(q) end}
