#include "TileManifestClient.h"

#include <QDir>
#include <QFile>
#include <QJsonDocument>
#include <QJsonParseError>
#include <QNetworkReply>
#include <QNetworkRequest>
#include <QRegularExpression>
#include <QSaveFile>
#include <QStandardPaths>
#include <QUrl>
#include <QUrlQuery>

namespace {
constexpr int kRequestTimeoutMs = 20'000;
constexpr int kPollIntervalMs = 15 * 60 * 1000;
const QRegularExpression kSha256(QStringLiteral("^[0-9a-f]{64}$"));
const QRegularExpression kSafeFileName(QStringLiteral("^[A-Za-z0-9._-]+$"));
const QRegularExpression kCountryCode(QStringLiteral("^[a-z]{2}$"));
const QRegularExpression kTileKey(QStringLiteral("^[A-Za-z0-9_-]{16,128}$"));

QString normalizedBase(QString value)
{
    value = value.trimmed();
    while (value.endsWith(QLatin1Char('/')))
        value.chop(1);
    return value;
}

QStringList changedFileNames(const QJsonObject &before, const QJsonObject &after)
{
    QStringList names;
    for (auto it = before.begin(); it != before.end(); ++it) {
        const QString name = it.key();
        const QString oldHash = it.value().toObject().value(QStringLiteral("sha256")).toString();
        const QString newHash = after.value(name).toObject().value(QStringLiteral("sha256")).toString();
        if (oldHash != newHash)
            names.append(name);
    }
    for (auto it = after.begin(); it != after.end(); ++it) {
        if (!before.contains(it.key()))
            names.append(it.key());
    }
    names.removeDuplicates();
    names.sort();
    return names;
}
} // namespace

TileManifestClient::TileManifestClient(QObject *parent)
    : QObject(parent)
{
    m_requestTimeout.setSingleShot(true);
    m_requestTimeout.setInterval(kRequestTimeoutMs);
    connect(&m_requestTimeout, &QTimer::timeout, this, [this]() {
        if (m_reply)
            m_reply->abort();
    });

    m_pollTimer.setInterval(kPollIntervalMs);
    connect(&m_pollTimer, &QTimer::timeout, this, &TileManifestClient::refresh);
}

QString TileManifestClient::tilesBaseUrl() const
{
    return m_tilesBaseUrl;
}

void TileManifestClient::setTilesBaseUrl(const QString &baseUrl)
{
    const QString normalized = normalizedBase(baseUrl);
    if (m_tilesBaseUrl == normalized)
        return;
    m_tilesBaseUrl = normalized;
    emit tilesBaseUrlChanged();

    // A manifest is meaningful only for the host that published it.
    m_manifest = {};
    m_files = {};
    m_hasManifest = false;
    m_unversionedUrlIssued = false;
    setReady(false);
}

bool TileManifestClient::isReady() const
{
    return m_ready;
}

QString TileManifestClient::lastError() const
{
    return m_lastError;
}

void TileManifestClient::setTileKey(const QString &key)
{
    const QString candidate = key.trimmed();
    if (candidate.isEmpty()) {
        m_tileKey.clear();
        return;
    }
    if (!kTileKey.match(candidate).hasMatch()) {
        setLastError(QStringLiteral("Tile key ignored: expected 16-128 URL-safe characters."));
        m_tileKey.clear();
        return;
    }
    m_tileKey = candidate;
}

void TileManifestClient::load()
{
    if (m_loading || m_tilesBaseUrl.isEmpty()) {
        if (m_tilesBaseUrl.isEmpty()) {
            setLastError(QStringLiteral("OPENVFR_TILES_BASE_URL is not configured."));
            setReady(true);
        }
        return;
    }

    m_loading = true;
    loadStoredManifest();
    fetchManifest();
    if (!m_pollTimer.isActive())
        m_pollTimer.start();
}

void TileManifestClient::refresh()
{
    if (m_tilesBaseUrl.isEmpty() || m_reply)
        return;
    fetchManifest();
}

QString TileManifestClient::tileUrl(const QString &fileName) const
{
    if (m_tilesBaseUrl.isEmpty() || !kSafeFileName.match(fileName).hasMatch())
        return {};

    QUrl url(m_tilesBaseUrl + QLatin1Char('/') + fileName);
    if (url.isValid() && url.scheme().isEmpty()) {
        // Relative tile bases (e.g. /tiles in a local reverse-proxy setup)
        // are supported. QMapLibre normally receives absolute production
        // tile URLs; the native app should configure an absolute base.
        url.setPath(url.path());
    }

    const QJsonObject entry = m_files.value(fileName).toObject();
    const QString hash = entry.value(QStringLiteral("sha256")).toString();
    QUrlQuery query(url);
    if (isValidSha256(hash))
        query.addQueryItem(QStringLiteral("v"), hash.left(12));
    if (!m_tileKey.isEmpty())
        query.addQueryItem(QStringLiteral("ovk"), m_tileKey);
    if (!query.isEmpty())
        url.setQuery(query);

    if (!m_hasManifest)
        const_cast<TileManifestClient *>(this)->m_unversionedUrlIssued = true;
    return url.toString(QUrl::FullyEncoded);
}

QString TileManifestClient::pmtilesUrl(const QString &fileName) const
{
    const QString url = tileUrl(fileName);
    return url.isEmpty() ? QString() : QStringLiteral("pmtiles://") + url;
}

QString TileManifestClient::archiveFileName(const QString &country, const QString &kind) const
{
    return archiveName(country, kind, m_files);
}

QString TileManifestClient::datasetFileName(const QString &country, const QString &kind) const
{
    return datasetName(country, kind);
}

bool TileManifestClient::isValidSha256(const QString &value)
{
    return kSha256.match(value).hasMatch();
}

QString TileManifestClient::archiveName(const QString &country, const QString &kind,
                                         const QJsonObject &files)
{
    const QString cc = country.toLower();
    static const QSet<QString> validKinds{
        QStringLiteral("basemap"), QStringLiteral("landuse"),
        QStringLiteral("hillshade"), QStringLiteral("contours")
    };
    if (!kCountryCode.match(cc).hasMatch() || !validKinds.contains(kind))
        return {};

    const QString plain = cc + QLatin1Char('-') + kind + QStringLiteral(".pmtiles");
    // The pipeline temporarily publishes next- twins for basemap, landuse
    // and hillshade. Contours never has a next- twin.
    if (kind == QStringLiteral("contours"))
        return plain;

    const QString next = QStringLiteral("next-") + plain;
    return files.contains(next) ? next : plain;
}

QString TileManifestClient::datasetName(const QString &country, const QString &kind)
{
    const QString cc = country.toLower();
    if (!kCountryCode.match(cc).hasMatch())
        return {};

    static const QHash<QString, QString> suffixes{
        {QStringLiteral("airspace"), QStringLiteral("airspace.geojson")},
        {QStringLiteral("aerodromes"), QStringLiteral("aerodromes.geojson")},
        {QStringLiteral("navaids"), QStringLiteral("navaids.geojson")},
        {QStringLiteral("waypoints"), QStringLiteral("waypoints.geojson")},
        {QStringLiteral("runways"), QStringLiteral("runways.geojson")},
        {QStringLiteral("runwayThresholds"), QStringLiteral("runway-thresholds.geojson")},
        {QStringLiteral("obstacles"), QStringLiteral("obstacles.geojson")},
        {QStringLiteral("landmarks"), QStringLiteral("landmarks.geojson")},
        {QStringLiteral("water"), QStringLiteral("water.geojson")},
        {QStringLiteral("lakes"), QStringLiteral("lakes.geojson")},
        {QStringLiteral("aeroways"), QStringLiteral("aeroways.geojson")},
        {QStringLiteral("aerodromeDetails"), QStringLiteral("aerodrome-details.geojson")},
        {QStringLiteral("aerodromesPreview"), QStringLiteral("aerodromes.preview.geojson")},
        {QStringLiteral("aerodromeDetailsPreview"), QStringLiteral("aerodrome-details.preview.geojson")}
    };
    const auto it = suffixes.constFind(kind);
    return it == suffixes.cend() ? QString() : cc + QLatin1Char('-') + it.value();
}

bool TileManifestClient::loadStoredManifest()
{
    QFile file(manifestPath());
    if (!file.open(QIODevice::ReadOnly))
        return false;

    QJsonParseError parseError;
    const QJsonDocument document = QJsonDocument::fromJson(file.readAll(), &parseError);
    if (parseError.error != QJsonParseError::NoError || !document.isObject())
        return false;

    const QJsonObject stored = document.object();
    if (stored.value(QStringLiteral("base")).toString() != m_tilesBaseUrl)
        return false;

    QString error;
    const QByteArray manifestJson = QJsonDocument(stored.value(QStringLiteral("manifest")).toObject()).toJson(QJsonDocument::Compact);
    if (!adoptManifest(manifestJson, false, &error)) {
        setLastError(QStringLiteral("Stored tile manifest rejected: %1").arg(error));
        return false;
    }
    return true;
}

void TileManifestClient::persistManifest() const
{
    const QString path = manifestPath();
    const QFileInfo info(path);
    if (!QDir().mkpath(info.absolutePath()))
        return;

    QJsonObject wrapper;
    wrapper.insert(QStringLiteral("base"), m_tilesBaseUrl);
    wrapper.insert(QStringLiteral("manifest"), m_manifest);

    QSaveFile file(path);
    if (!file.open(QIODevice::WriteOnly))
        return;
    file.write(QJsonDocument(wrapper).toJson(QJsonDocument::Compact));
    file.commit();
}

void TileManifestClient::fetchManifest()
{
    if (m_tilesBaseUrl.isEmpty() || m_reply)
        return;

    QUrl url(m_tilesBaseUrl + QStringLiteral("/manifest.json"));
    QNetworkRequest request(url);
    request.setAttribute(QNetworkRequest::CacheLoadControlAttribute, QNetworkRequest::AlwaysNetwork);
    request.setRawHeader("Cache-Control", "no-cache");
    request.setRawHeader("Pragma", "no-cache");

    m_reply = m_network.get(request);
    m_requestTimeout.start();

    connect(m_reply, &QNetworkReply::finished, this, [this]() {
        QPointer<QNetworkReply> reply = m_reply;
        m_requestTimeout.stop();
        m_reply = nullptr;

        if (!reply)
            return;

        const QByteArray bytes = reply->readAll();
        const auto networkError = reply->error();
        const QString networkErrorText = reply->errorString();
        reply->deleteLater();

        if (networkError != QNetworkReply::NoError) {
            setLastError(QStringLiteral("Tile manifest request failed: %1").arg(networkErrorText));
            setReady(true); // A stored manifest, if available, remains usable.
            m_loading = false;
            return;
        }

        QString parseError;
        if (!adoptManifest(bytes, true, &parseError)) {
            setLastError(QStringLiteral("Tile manifest rejected: %1").arg(parseError));
            setReady(true);
            m_loading = false;
            return;
        }

        setLastError({});
        persistManifest();
        m_loading = false;
    });
}

bool TileManifestClient::adoptManifest(const QByteArray &json, bool fromNetwork, QString *error)
{
    QJsonParseError parseError;
    const QJsonDocument document = QJsonDocument::fromJson(json, &parseError);
    if (parseError.error != QJsonParseError::NoError || !document.isObject()) {
        if (error)
            *error = parseError.errorString();
        return false;
    }

    const QJsonObject raw = document.object();
    const QJsonValue rawFilesValue = raw.value(QStringLiteral("files"));
    if (!rawFilesValue.isObject()) {
        if (error)
            *error = QStringLiteral("missing files object");
        return false;
    }

    QJsonObject cleanFiles;
    const QJsonObject rawFiles = rawFilesValue.toObject();
    for (auto it = rawFiles.begin(); it != rawFiles.end(); ++it) {
        if (!kSafeFileName.match(it.key()).hasMatch() || !it.value().isObject())
            continue;
        const QJsonObject entry = it.value().toObject();
        const QString hash = entry.value(QStringLiteral("sha256")).toString();
        if (!isValidSha256(hash))
            continue;

        QJsonObject cleanEntry;
        cleanEntry.insert(QStringLiteral("sha256"), hash);
        const double bytes = entry.value(QStringLiteral("bytes")).toDouble();
        if (bytes >= 0 && qIsFinite(bytes))
            cleanEntry.insert(QStringLiteral("bytes"), bytes);
        const QJsonObject rawLevels = entry.value(QStringLiteral("levels")).toObject();
        QJsonObject cleanLevels;
        for (const QString levelName : {QStringLiteral("low"), QStringLiteral("medium")}) {
            const QJsonObject level = rawLevels.value(levelName).toObject();
            const int maxZoom = level.value(QStringLiteral("maxzoom")).toInt(-1);
            const double levelBytes = level.value(QStringLiteral("bytes")).toDouble(0);
            if (maxZoom >= 0 && maxZoom < 24 && levelBytes > 0 && qIsFinite(levelBytes)) {
                QJsonObject cleanLevel;
                cleanLevel.insert(QStringLiteral("maxzoom"), maxZoom);
                cleanLevel.insert(QStringLiteral("bytes"), levelBytes);
                cleanLevels.insert(levelName, cleanLevel);
            }
        }
        if (!cleanLevels.isEmpty())
            cleanEntry.insert(QStringLiteral("levels"), cleanLevels);
        cleanFiles.insert(it.key(), cleanEntry);
    }

    QJsonObject clean;
    clean.insert(QStringLiteral("generated_at"), raw.value(QStringLiteral("generated_at")).toString());
    clean.insert(QStringLiteral("countries"), raw.value(QStringLiteral("countries")).toObject());
    clean.insert(QStringLiteral("airspace_classes"), raw.value(QStringLiteral("airspace_classes")).toObject());
    clean.insert(QStringLiteral("files"), cleanFiles);

    const bool wasManifest = m_hasManifest;
    const QStringList changed = changedFileNames(m_files, cleanFiles);
    const bool versioningOnly = !wasManifest && m_unversionedUrlIssued;

    m_manifest = clean;
    m_files = cleanFiles;
    m_hasManifest = true;
    setReady(true);

    if (wasManifest && !changed.isEmpty())
        emit manifestChanged(changed, false);
    else if (!wasManifest && versioningOnly)
        emit manifestChanged({}, true);

    if (fromNetwork && error)
        error->clear();
    return true;
}

void TileManifestClient::setReady(bool ready)
{
    if (m_ready == ready)
        return;
    m_ready = ready;
    emit readyChanged();
}

void TileManifestClient::setLastError(const QString &error)
{
    if (m_lastError == error)
        return;
    m_lastError = error;
    emit lastErrorChanged();
}

QString TileManifestClient::manifestPath() const
{
    const QString dataPath = QStandardPaths::writableLocation(QStandardPaths::AppDataLocation);
    return QDir(dataPath).filePath(QStringLiteral("tile-manifest.json"));
}
