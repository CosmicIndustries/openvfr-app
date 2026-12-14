#include "OsmMapItem.h"

#include <QDateTime>
#include <QDir>
#include <QImage>
#include <QNetworkDiskCache>
#include <QMetaObject>
#include <QNetworkReply>
#include <QNetworkCacheMetaData>
#include <QNetworkRequest>
#include <QPainter>
#include <QQuickItem>
#include <QStandardPaths>
#include <QtMath>

#include <cmath>
#include <utility>

namespace {
constexpr double kTileSize = 256.0;
constexpr double kPi = 3.14159265358979323846;
constexpr double kMaxMercatorLatitude = 85.05112878;
constexpr int kMinimumZoom = 2;
constexpr int kMaximumZoom = 19;
constexpr qint64 kDiskCacheLimit = 512LL * 1024LL * 1024LL;

double longitudeToWorldX(double longitude, double worldSize)
{
    return ((longitude + 180.0) / 360.0) * worldSize;
}

double latitudeToWorldY(double latitude, double worldSize)
{
    const double clamped = qBound(-kMaxMercatorLatitude, latitude, kMaxMercatorLatitude);
    const double radians = qDegreesToRadians(clamped);
    const double mercator = std::asinh(std::tan(radians));
    return (1.0 - mercator / M_PI) * 0.5 * worldSize;
}

double worldYToLatitude(double y, double worldSize)
{
    const double normalized = 1.0 - (2.0 * y / worldSize);
    return qRadiansToDegrees(std::atan(std::sinh(normalized * kPi)));
}

int wrappedTileX(int x, int tileCount)
{
    return ((x % tileCount) + tileCount) % tileCount;
}
} // namespace

OsmMapItem::OsmMapItem(QQuickItem *parent)
    : QQuickPaintedItem(parent)
{
    setAntialiasing(false);
    setOpaquePainting(true);
    setAcceptedMouseButtons(Qt::NoButton);

    connect(this, &QQuickItem::widthChanged, this, [this]() { update(); });
    connect(this, &QQuickItem::heightChanged, this, [this]() { update(); });

    m_tiles.setMaxCost(32 * 1024); // Approximately 32 MiB, cost is in KiB.

    const QString cacheRoot = QStandardPaths::writableLocation(QStandardPaths::CacheLocation);
    const QString cacheDirectory = cacheRoot + QStringLiteral("/osm-tiles");
    QDir().mkpath(cacheDirectory);

    m_diskCache = new QNetworkDiskCache;
    m_diskCache->setCacheDirectory(cacheDirectory);
    m_diskCache->setMaximumCacheSize(kDiskCacheLimit);
    m_network.setCache(m_diskCache);
}

void OsmMapItem::setCenterLatitude(double latitude)
{
    const double clamped = qBound(-kMaxMercatorLatitude, latitude, kMaxMercatorLatitude);
    if (qFuzzyCompare(m_centerLatitude, clamped))
        return;

    m_centerLatitude = clamped;
    emit viewChanged();
    update();
}

void OsmMapItem::setCenterLongitude(double longitude)
{
    double wrapped = std::fmod(longitude + 180.0, 360.0);
    if (wrapped < 0.0)
        wrapped += 360.0;
    wrapped -= 180.0;

    if (qFuzzyCompare(m_centerLongitude, wrapped))
        return;

    m_centerLongitude = wrapped;
    emit viewChanged();
    update();
}

void OsmMapItem::setZoomLevel(double zoom)
{
    const double clamped = qBound(static_cast<double>(kMinimumZoom),
                                  zoom,
                                  static_cast<double>(kMaximumZoom));
    if (qFuzzyCompare(m_zoomLevel, clamped))
        return;

    m_zoomLevel = clamped;
    emit viewChanged();
    update();
}

void OsmMapItem::zoomBy(double delta)
{
    if (!std::isfinite(delta))
        return;
    setZoomLevel(m_zoomLevel + delta);
}

void OsmMapItem::updateCenterFromWorldPixels(double x, double y, double worldSize)
{
    if (worldSize <= 0.0)
        return;

    double longitude = std::fmod((x / worldSize) * 360.0 + 180.0, 360.0);
    if (longitude < 0.0)
        longitude += 360.0;
    longitude -= 180.0;

    const double clampedY = qBound(0.0, y, worldSize);
    const double latitude = worldYToLatitude(clampedY, worldSize);

    m_centerLongitude = longitude;
    m_centerLatitude = qBound(-kMaxMercatorLatitude, latitude, kMaxMercatorLatitude);
    emit viewChanged();
    update();
}

void OsmMapItem::pan(double dx, double dy)
{
    if (!std::isfinite(dx) || !std::isfinite(dy) || width() <= 0.0 || height() <= 0.0)
        return;

    const double worldSize = kTileSize * std::pow(2.0, m_zoomLevel);
    const double centerX = longitudeToWorldX(m_centerLongitude, worldSize) + dx;
    const double centerY = latitudeToWorldY(m_centerLatitude, worldSize) + dy;
    updateCenterFromWorldPixels(centerX, centerY, worldSize);
}

void OsmMapItem::setErrorString(const QString &message)
{
    if (m_errorString == message)
        return;
    m_errorString = message;
    emit statusChanged();
}

void OsmMapItem::scheduleTileRequest(const QString &key, int zoom, int x, int y)
{
    // QQuickPaintedItem::paint() runs on Qt's scene-graph render thread.
    // Marshal network/cache operations back to this item's GUI thread.
    m_scheduledMutex.lock();
    if (m_scheduled.contains(key)) {
        m_scheduledMutex.unlock();
        return;
    }
    m_scheduled.insert(key);
    m_scheduledMutex.unlock();

    QMetaObject::invokeMethod(this, [this, key, zoom, x, y]() {
        m_scheduledMutex.lock();
        m_scheduled.remove(key);
        m_scheduledMutex.unlock();
        requestTile(key, zoom, x, y);
    }, Qt::QueuedConnection);
}

void OsmMapItem::requestTile(const QString &key, int zoom, int x, int y)
{
    if (m_inFlight.contains(key))
        return;

    const qint64 now = QDateTime::currentMSecsSinceEpoch();
    const qint64 retryAt = m_failedUntil.value(key, 0);
    if (retryAt > now)
        return;
    if (retryAt != 0)
        m_failedUntil.remove(key);

    m_inFlight.insert(key);

    const QUrl url(QStringLiteral("https://tile.openstreetmap.org/%1/%2/%3.png")
                       .arg(zoom)
                       .arg(x)
                       .arg(y));
    QNetworkRequest request(url);
    request.setRawHeader(
        QByteArrayLiteral("User-Agent"),
        QByteArrayLiteral("OpenVFR/0.1.0 (+https://github.com/CosmicIndustries/openvfr-app)"));
    // PreferNetwork revalidates stale cache entries instead of returning
    // stale map tiles; fresh, valid HTTP cache entries are still reusable.
    request.setAttribute(QNetworkRequest::CacheLoadControlAttribute,
                         QNetworkRequest::PreferNetwork);

    QNetworkReply *reply = m_network.get(request);
    connect(reply, &QNetworkReply::finished, this, [this, reply, key]() {
        m_inFlight.remove(key);

        if (reply->error() == QNetworkReply::NoError) {
            QImage image;
            const QByteArray payload = reply->readAll();
            if (image.loadFromData(payload) && !image.isNull()) {
                const int costKiB = qMax(1, static_cast<int>((image.sizeInBytes() + 1023) / 1024));
                m_tiles.insert(key, new QImage(std::move(image)), costKiB);

                // Keep the decoded in-memory copy no longer than the server's
                // HTTP expiry. If the response has no readable expiry, use
                // the OSM policy's seven-day minimum cache fallback.
                const QDateTime expiry = m_diskCache->metaData(reply->url()).expirationDate();
                m_memoryExpiry.insert(
                    key,
                    expiry.isValid() ? expiry : QDateTime::currentDateTimeUtc().addDays(7));
                m_failedUntil.remove(key);
                if (!m_mapReady) {
                    m_mapReady = true;
                    emit statusChanged();
                }
                if (!m_errorString.isEmpty())
                    setErrorString(QString());
            } else {
                m_failedUntil.insert(key, QDateTime::currentMSecsSinceEpoch() + 30000);
                setErrorString(QStringLiteral("OSM returned an unreadable map tile."));
            }
        } else {
            m_failedUntil.insert(key, QDateTime::currentMSecsSinceEpoch() + 30000);
            setErrorString(QStringLiteral("OSM tile request failed: %1").arg(reply->errorString()));
        }

        reply->deleteLater();
        update();
    });
}

void OsmMapItem::paint(QPainter *painter)
{
    painter->fillRect(boundingRect(), QColor(QStringLiteral("#d9e2e8")));

    if (width() <= 0.0 || height() <= 0.0)
        return;

    const int tileZoom = qBound(kMinimumZoom, static_cast<int>(std::floor(m_zoomLevel)), kMaximumZoom);
    const int tileCount = 1 << tileZoom;
    const double scale = std::pow(2.0, m_zoomLevel - tileZoom);
    const double tileDrawSize = kTileSize * scale;
    const double worldSize = kTileSize * std::pow(2.0, m_zoomLevel);

    const double centerX = longitudeToWorldX(m_centerLongitude, worldSize);
    const double centerY = latitudeToWorldY(m_centerLatitude, worldSize);
    const double left = centerX - width() * 0.5;
    const double top = centerY - height() * 0.5;

    const int firstX = static_cast<int>(std::floor(left / tileDrawSize));
    const int lastX = static_cast<int>(std::floor((left + width()) / tileDrawSize));
    const int firstY = static_cast<int>(std::floor(top / tileDrawSize));
    const int lastY = static_cast<int>(std::floor((top + height()) / tileDrawSize));

    for (int tileY = firstY; tileY <= lastY; ++tileY) {
        if (tileY < 0 || tileY >= tileCount)
            continue;

        for (int tileX = firstX; tileX <= lastX; ++tileX) {
            const int x = wrappedTileX(tileX, tileCount);
            const QString key = QStringLiteral("%1/%2/%3").arg(tileZoom).arg(x).arg(tileY);
            const QRectF target(tileX * tileDrawSize - left,
                                tileY * tileDrawSize - top,
                                tileDrawSize,
                                tileDrawSize);

            QImage *tile = m_tiles.object(key);
            const QDateTime expiry = m_memoryExpiry.value(key);
            if (tile && expiry.isValid() && expiry > QDateTime::currentDateTimeUtc()) {
                painter->drawImage(target, *tile);
            } else {
                if (tile) {
                    m_tiles.remove(key);
                    m_memoryExpiry.remove(key);
                }
                scheduleTileRequest(key, tileZoom, x, tileY);
            }
        }
    }
}
