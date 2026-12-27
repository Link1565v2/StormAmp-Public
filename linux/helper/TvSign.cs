using System.Text.Json.Nodes;
using StormAmp.TvSign;
using StormAmp.YtmClient.Secrets;

namespace StormAmp.Helper;

/// <summary>
/// stormamp-helper tvsign: the Samsung TV app signed with the person's own certificates and installed on their own
/// TVs from here, the Windows app's tvsign (MainForm's TvApps) with the Electron app (linux/StormAmpPlayer/src/
/// tvsign.js) in place of the window. Everything real is in tvsign/, unchanged; the passwords are kept in
/// ~/.local/share/stormamp (a file only this user can read), never by the Electron app and never sent anywhere.
///
/// In:  {"set":{"base":..,"cookie":..}}                 the server's address now and the sign-in cookie
///      {"call":n,"action":"update"|"check"|..,"args":{..}}   one of the page's actions (bridge.js tvCall)
///      {"op":"look"}                                    the page looked: a moment to ask the server again
/// Out: {"state":{...}}                                  how things stand (the page's ppeTv), on every change
///      {"done":n,"result":{...}}                        a call's answer: the new state, or {"error": ".."}
/// </summary>
static class TvSignJob
{
    public static async Task Run(string data)
    {
        var tv = new SamsungTv(data, SecretStore.ForThisComputer(data), () => Program.Base, () => Program.Cookie);
        tv.Changed += json => Program.Send(new JsonObject { ["state"] = JsonNode.Parse(json) });
        tv.Log += t => Console.Error.WriteLine(t);
        Program.Send(new JsonObject { ["state"] = JsonNode.Parse(tv.Last()) });
        tv.Start();
        bool haveBase = false;
        await Program.Lines(m =>
        {
            // (signed in, or the server's address known, for the first time: the relay asks now, not after its wait)
            if (m["set"] is not null && !haveBase && Program.Base.Length > 0) { haveBase = true; tv.RelayWake(); }
            if (m["op"]?.GetValue<string>() == "look") tv.Last();
            if (m["call"] is JsonNode c)
            {
                var id = c.GetValue<int>();
                var action = m["action"]?.GetValue<string>() ?? "";
                var args = (m["args"] as JsonObject)?.ToJsonString() ?? "{}";
                // (off the reading thread: adding a TV asks it first, and finding certificates looks around)
                _ = Task.Run(() =>
                {
                    string r;
                    try { r = tv.Call(action, args); }
                    catch (Exception e) { r = new JsonObject { ["error"] = e.Message }.ToJsonString(); }
                    Program.Send(new JsonObject { ["done"] = id, ["result"] = JsonNode.Parse(r) });
                });
            }
        });
        tv.Close();
    }
}
