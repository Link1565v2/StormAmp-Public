using System.Text.Json.Nodes;
using StormAmpPlayer;

namespace StormAmp.Helper;

/// <summary>
/// stormamp-helper rip: Rip CD, the Windows app's own CdRip (careful reading, AccurateRip, FLAC made here, tags, the
/// server for other formats and the library) with LinuxCdReader for the drive. The Electron app
/// (linux/StormAmpPlayer/src/rip.js) is the window: it keeps the folder and the drives' offsets in its settings.
///
/// In:  {"op":"scan","id":n}                       the drives and the disc in each
///      {"op":"start","job":{..},"folder":".."}    a rip (the page's JSON, CdRip.Parse), the app's Rip To Folder folder
///      {"op":"cancel"}  {"op":"skip","track":n}  {"op":"again"}  {"op":"eject","drive":"sr0"}
/// Out: {"scan":n,"json":[..]}                     CdRip.Scan's answer (or {"error"})
///      {"clip":n,"json":{..}}                     CdRip.Clip's answer ({"op":"clip","id":n,"drive","track","percent","disc"})
///      {"started":"","model":"..","offset":n}     a rip begun ("" ) or why not
///      {"again":""}                               doubtful tracks being read again ("") or why not
///      {"status":{...}}                           how the rip's going (the page's ppeRip)
/// </summary>
static class RipJob
{
    public static async Task Run(string data)
    {
        var api = new ServerApi(() => Program.Base, _ => Program.Cookie);
        var rip = new CdRip(d => new LinuxCdReader(d), new RipServer(api), Path.Combine(data, "rip-work"), Path.Combine(data, "rip-reports"), Path.Combine(data, "rip-discs"));
        rip.Changed += json => Program.Send(new JsonObject { ["status"] = JsonNode.Parse(json) });
        Program.Send(new JsonObject { ["status"] = JsonNode.Parse(rip.StatusJson()) });
        await Program.Lines(m =>
        {
            switch (m["op"]?.GetValue<string>())
            {
                case "scan":
                    int id = m["id"]?.GetValue<int>() ?? 0;
                    _ = Task.Run(() =>
                    {
                        JsonNode answer;
                        try { answer = CdRip.Scan(LinuxCdReader.Drives(), d => new LinuxCdReader(d), Path.Combine(data, "rip-discs")); }
                        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { answer = new JsonObject { ["error"] = e.Message }; }
                        Program.Send(new JsonObject { ["scan"] = id, ["json"] = answer });
                    });
                    break;
                case "clip":
                    int cid = m["id"]?.GetValue<int>() ?? 0, ct = m["track"]?.GetValue<int>() ?? 0, cp = m["percent"]?.GetValue<int>() ?? 0;
                    string cdrive = m["drive"]?.GetValue<string>() ?? "", cdisc = m["disc"]?.GetValue<string>() ?? "";
                    _ = Task.Run(() => Program.Send(new JsonObject { ["clip"] = cid, ["json"] = LinuxCdReader.IsName(cdrive) ? rip.Clip(cdrive, ct, cp, cdisc)
                        : new JsonObject { ["error"] = "That isn't one of this computer's CD drives" } }));
                    break;
                case "start":
                    string why;
                    CdRip.Job? job = null;
                    try
                    {
                        job = CdRip.Parse((m["job"] ?? new JsonObject()).ToJsonString(), m["folder"]?.GetValue<string>());
                        why = LinuxCdReader.IsName(job.Drive) ? rip.Start(job) : "That isn't one of this computer's CD drives";
                    }
                    catch (Exception e) when (e is ArgumentException or System.Text.Json.JsonException or InvalidOperationException) { why = e.Message; }
                    Program.Send(new JsonObject { ["started"] = why, ["model"] = job?.Model ?? "", ["offset"] = job?.Offset ?? 0 });
                    break;
                case "cancel": rip.Cancel(); break;
                case "skip": rip.Skip(m["track"]?.GetValue<int>() ?? 0); break;
                case "again": Program.Send(new JsonObject { ["again"] = rip.Again() }); break;
                case "eject":
                    var drive = m["drive"]?.GetValue<string>() ?? "";
                    if (rip.Running || !LinuxCdReader.IsName(drive)) break;
                    _ = Task.Run(() =>
                    {
                        try { using var cd = new LinuxCdReader(drive); cd.Eject(); }
                        catch (Exception e) when (e is IOException or ArgumentException or UnauthorizedAccessException) { }
                    });
                    break;
            }
        });
        // (the app's gone: a rip under way cancelled as its own Cancel does, and given a moment to tidy up - MainForm)
        if (rip.Running)
        {
            rip.Cancel();
            try { rip.Wait(TimeSpan.FromSeconds(3)); } catch (AggregateException) { }
        }
    }
}
