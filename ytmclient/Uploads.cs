using System.Text;

namespace StormAmp.YtmClient;

/// <summary>
/// Sending a file to YouTube Music, the way a browser does it - the only way Google takes
/// uploads at all. Two calls:
///   1. POST upload.youtube.com/.../usermusic/http, saying how big the file is and what it's
///      called, which answers with the address to put it at (X-Goog-Upload-URL).
///   2. POST the bytes there, telling it this is the whole file (upload, finalize).
/// Both carry the session's SAPISIDHASH header. Worked out from ytmusicapi's
/// UploadsMixin.upload_song, which is what the server uses.
/// </summary>
public static class Uploads
{
    /// <summary>What YouTube Music takes. Anything else has to be converted first (StormAmp's
    /// server does that when it hands a file over).</summary>
    public static readonly string[] Types = ["mp3", "m4a", "wma", "flac", "ogg"];

    /// <summary>300 MB a file, Google's limit.</summary>
    public const long Limit = 300 * 1024 * 1024;

    /// <summary>Would YouTube Music take this file? null if it would, else why not, in words to
    /// show the person.</summary>
    public static string? Refuse(string path)
    {
        var ext = Path.GetExtension(path).TrimStart('.').ToLowerInvariant();
        if (!Types.Contains(ext))
            return $"YouTube Music doesn't take {(ext.Length > 0 ? "." + ext : "that kind of")} files "
                   + $"(only {string.Join(", ", Types)})";
        var size = new FileInfo(path).Length;
        if (size >= Limit)
            return $"That file is {size / (1024 * 1024)} MB, over YouTube Music's 300 MB limit";
        if (size == 0) return "That file is empty";
        return null;
    }

    /// <summary>
    /// Send one file. Throws <see cref="YtmException"/> if YouTube Music wouldn't take it; the
    /// message is meant to be shown as it is. 409 means this very file is among the person's
    /// uploads already, which isn't a failure - it's there.
    /// </summary>
    public static async Task UploadAsync(HttpClient http, YtmSession session, string path,
                                         CancellationToken ct = default)
    {
        if (Refuse(path) is { } why) throw new YtmException(why);
        var size = new FileInfo(path).Length;
        var name = Path.GetFileName(path);

        string url;
        using (var start = new HttpRequestMessage(HttpMethod.Post, Endpoints.UploadStart))
        {
            session.Sign(start);
            start.Headers.TryAddWithoutValidation("X-Goog-Upload-Command", "start");
            start.Headers.TryAddWithoutValidation("X-Goog-Upload-Protocol", "resumable");
            start.Headers.TryAddWithoutValidation("X-Goog-Upload-Header-Content-Length", size.ToString());
            // the name goes in a form body, unencoded, as the browser sends it (the server names
            // the file safely before handing it over: musicservices.upload_name)
            start.Content = new StringContent("filename=" + name, Encoding.UTF8);
            start.Content.Headers.Remove("Content-Type");
            start.Content.Headers.TryAddWithoutValidation("Content-Type", "application/x-www-form-urlencoded;charset=utf-8");
            using var r = await http.SendAsync(start, ct);
            if ((int)r.StatusCode == 401 || (int)r.StatusCode == 403)
                throw new YtmSignedOutException($"YouTube Music wouldn't take the upload ({(int)r.StatusCode}): sign in again");
            if (!r.IsSuccessStatusCode)
                throw new YtmException($"YouTube Music wouldn't start the upload (HTTP {(int)r.StatusCode})");
            url = r.Headers.TryGetValues("X-Goog-Upload-URL", out var v) ? v.FirstOrDefault() ?? "" : "";
            if (url.Length == 0)
                throw new YtmException("YouTube Music didn't say where to put the file (no X-Goog-Upload-URL)");
        }

        await using var file = File.OpenRead(path);
        using var send = new HttpRequestMessage(HttpMethod.Post, url);
        session.Sign(send);
        send.Headers.TryAddWithoutValidation("X-Goog-Upload-Command", "upload, finalize");
        send.Headers.TryAddWithoutValidation("X-Goog-Upload-Offset", "0");
        send.Content = new StreamContent(file);
        send.Content.Headers.TryAddWithoutValidation("Content-Type", "application/octet-stream");
        using var done = await http.SendAsync(send, ct);
        if (done.IsSuccessStatusCode) return;
        if ((int)done.StatusCode == 409)
            throw new YtmAlreadyThereException("YouTube Music has this file already");
        if ((int)done.StatusCode is 401 or 403)
            throw new YtmSignedOutException($"YouTube Music signed this app out partway through ({(int)done.StatusCode}): sign in again");
        throw new YtmException($"YouTube Music didn't take the upload (HTTP {(int)done.StatusCode})");
    }
}

/// <summary>The session has lapsed or been refused: nothing else will upload until it's signed
/// in again.</summary>
public sealed class YtmSignedOutException(string message) : YtmException(message);

/// <summary>This file is among the person's uploads already: not a failure, it's there.</summary>
public sealed class YtmAlreadyThereException(string message) : YtmException(message);
