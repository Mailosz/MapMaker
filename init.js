let undoStack = [];
let redoStack = [];
let editedTerritoryMarkers = [];
let editedTerritoryStandaloneMarkers = [];
let editedTerritory = null;
let territories = [];
let savedOn = 0;
let currentDraft = {
    timestamp: Date.now(),
    data: null,
    persistedToDisk: false,
    fileName: null
};
let drafts = [];
let currentProjectName = "";

let data = {
    v: 1,
    name: "Nienazwany projekt",
    groups: [
        {
            territories: []
        }
    ],
}

let territoriesSource;
let territoriesSourceGeojson = {
    'type': 'FeatureCollection',
    'features': []
}

// Initialize the map       
let map = new maplibregl.Map({
    container: 'map-container',
    style: "style.json",
    center: [22, 50], // starting position [lng, lat]
    zoom: 9 // starting zoom
});
const canvas = map.getCanvasContainer();


map.addControl(new maplibregl.NavigationControl({
    visualizePitch: true,
    visualizeRoll: true,
    showZoom: true,
    showCompass: true
}));

// Add geolocate control to the map.
map.addControl(
    new maplibregl.GeolocateControl({
        positionOptions: {
            enableHighAccuracy: true
        },
        trackUserLocation: false
    })
);
map.doubleClickZoom.disable();


map.on('load', () => {
    // Add a source and layer displaying a point which will be dragged around.

    territoriesSource = map.getSource(`territories-source`);

    territoriesSource.setData(territoriesSourceGeojson);

    loadData(data);
    if (territories.length > 0) {
        selectTerritoryForEditing(territories[0]);
    }

});

function markerLabelForIndex(index) {
    let label = '';
    for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) {
        label = String.fromCharCode(65 + (value - 1) % 26) + label;
    }
    return label;
}


function updateTerritoriesSource() {
    const markerFeatures = editedTerritory
        ? (editedTerritory.markers || []).map((marker, index) => ({
            type: "Feature",
            geometry: {
                type: "Point",
                coordinates: marker.coords
            },
            properties: {
                markerLabel: markerLabelForIndex(index)
            }
        }))
        : [];

    territoriesSource.setData({
        type: "FeatureCollection",
        features: [...territoriesSourceGeojson.features, ...markerFeatures]
    });
}

map.on('click', (e) => {
    const features = map.queryRenderedFeatures(e.point);

    if (features.length > 0 && features[0].source == 'territories-source') {
        const territoryId = features[0].properties.id;
        const territoryData = territories.find(t => t.id === territoryId);
        selectTerritoryForEditing(territoryData);
    } else {
        selectTerritoryForEditing(null);
    }
});

map.on('dblclick', (e) => {
    const features = map.queryRenderedFeatures(e.point);

    console.log("Features:", features);
});


