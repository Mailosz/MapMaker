document.getElementById("map-container").addEventListener('touchmove', e => e.preventDefault(), { passive: false });







function deleteTerritoryVisuals(territory) {
    //remove territory from source
    territoriesSourceGeojson.features.splice(territoriesSourceGeojson.features.findIndex(feature => feature.properties.id === territory.id), 1);

    updateTerritoriesSource();

    territory.listElement.remove();
}

function deleteTerritory(territory) {
    let index = territories.findIndex(t => t.id === territory.id);
    deleteTerritoryVisuals(territory);
    territories.splice(index, 1);

    if (editedTerritory && editedTerritory.id === territory.id) {
        selectTerritoryForEditing(null);
    }

    return index;
}

/**
 * Creates the visuals (list element, and geojson source entry) for the territory and adds them to the map and list
 * @param {*} territory 
 */
function createTerritoryVisuals(territory) {

    //insert geojson into source
    territoriesSourceGeojson.features.push(territory.geojson);

    if (territory.listElement) {
        territory.listElement.remove();
    }
    createListElement(territory);
}

function toggleShowAll(show) {

    commitChangeset(territories.map(territory => ({
        id: territory.id,
        data: {
            visible: show
        }
    })));

}

function updateAllTerritories() {

    for (let territory of territories) {
        updateTerrritory(territory);
    }
}

function updateTerrritory(territoryData) {
    refreshTerritoryGeojson(territoryData);
    updateTerritoriesSource(territoryData);
    territoryData.listElement.setAttribute('label', `${territoryData.number} - ${territoryData.name}`);
    territoryData.listElement.setAttribute('label', `${territoryData.number} - ${territoryData.name}`);
    territoryData.listElement.setAttribute('label', `${territoryData.number} - ${territoryData.name}`);
    territoryData.listElement.isChecked = territoryData.visible;
}


function removeEditingMarkers() {
    editedTerritoryMarkers.forEach(node => {
        node.marker.remove();
        node.halfpoint.remove();
    });
    editedTerritoryMarkers = [];

    editedTerritoryStandaloneMarkers.forEach(item => item.marker.remove());
    editedTerritoryStandaloneMarkers = [];
}

function getPolygonMarkers(polygonIndex) {
    return editedTerritoryMarkers.filter(node => node.polygonIndex === polygonIndex);
}

function getPolygonMarkerIndex(node) {
    return getPolygonMarkers(node.polygonIndex).findIndex(marker => marker === node);
}

function selectTerritoryForEditing(territoryData, polygonIndex = 0) {
    removeEditingMarkers();

    if (editedTerritory) {
        editedTerritory.listElement.classList.remove('selected');
    }

    editedTerritory = territoryData;

    if (!territoryData) {
        document.getElementById('territory-form').setAttribute('disabled', '');
        updateTerritoriesSource();
        return;
    }

    for (let polygonIndex = 0; polygonIndex < territoryData.coords.length; polygonIndex++) {
        territoryData.coords[polygonIndex].forEach((point, index) => {
            editedTerritoryMarkers.push(createNodeMarker(point, index, territoryData, polygonIndex));
        });
    }

    for (const markerData of territoryData.markers || []) {
        editedTerritoryStandaloneMarkers.push(createStandaloneMarker(markerData, territoryData));
    }


    territoryData.listElement.classList.add('selected');
    updateTerritoriesSource();

    let form = document.getElementById('territory-form');
    form.removeAttribute('disabled');
    document.getElementById('number-input').value = territoryData.number;
    document.getElementById('name-input').value = territoryData.name;
    document.getElementById('fill-input').value = territoryData.fill;
    document.getElementById('stroke-input').value = territoryData.stroke;
    document.getElementById('thickness-input').value = territoryData.thickness;
    document.getElementById('opacity-input').value = territoryData.opacity;
}


function createNodeMarker(point, index, territoryData, polygonIndex) {

    let marker = new maplibregl.Marker({
        draggable: true,
        element: document.createElement('div'),
        className: 'point-marker'
    })
        .setLngLat(point)
        .addTo(map);

    let halfpoint = new maplibregl.Marker({
        draggable: true,
        element: document.createElement('div'),
        className: 'halfpoint-marker'
    })
        .setLngLat(getHalfpointPosition(territoryData.coords[polygonIndex][index === 0 ? territoryData.coords[polygonIndex].length - 1 : index - 1], point))
        .addTo(map);

    let nodeMarker = {
        marker: marker,
        halfpoint: halfpoint,
        index: index,
        polygonIndex: polygonIndex
    };

    marker.on('drag', () => {
        nodeDrag(nodeMarker, territoryData, polygonIndex);
    });

    marker.getElement().addEventListener('dblclick', (event) => {
        event.stopPropagation();
        nodeDblClick(nodeMarker, territoryData);
    });

    marker.getElement().addEventListener('click', (event) => {
        event.stopPropagation();
    });

    marker.on('dragend', () => {
        nodeDragEnd(nodeMarker, territoryData, polygonIndex);
    });

    halfpoint.once('dragstart', () => {
        addNode(nodeMarker, territoryData, polygonIndex);
    });

    return nodeMarker;
}

function getHalfpointPosition(p1, p2) { return [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2] }

function refreshTerritoryGeojson(territoryData) {

    territoryData.geojson.geometry = {
        "type": "MultiPolygon",
        "coordinates": territoryData.coords.map(polygon => [
            [...polygon, polygon[0]]
        ])
    }

    territoryData.geojson.properties.fillColor = territoryData.fill;
    territoryData.geojson.properties.strokeColor = territoryData.stroke;
    territoryData.geojson.properties.thickness = territoryData.thickness;
    territoryData.geojson.properties.fillOpacity = territoryData.opacity;

}



function createTrianglePolygonOnScreen() {
    let center = map.getCenter();
    let projected = map.project(center);
    let size = map.unproject([projected.x + 50, projected.y + 50]).lng - map.unproject(projected).lng;


    return [[center.lng - size, center.lat], [center.lng + size, center.lat], [center.lng, center.lat + size]];
}

function addPolygonToTerritory(territory) {
    recordChangeset([{
        id: territory.id,
        data: {
            coords: territory.coords.map((polygon) => Array.from(polygon))
        }
    }]);

    territory.coords.push(createTrianglePolygonOnScreen());
    documentChanged();

    refreshTerritoryGeojson(territory);
    updateTerritoriesSource(territory);
    selectTerritoryForEditing(territory);
}


function addNewTerritory() {
    let number = getNewTerritoryNumber();

    const newTerritoryData = {
        name: number,
        desc: `Teren ${number}`,
        coords: [createTrianglePolygonOnScreen()],
        markers: [],
        hiddenLayers: [],
        fill: document.getElementById("fill-input")?.value ?? "#000088",
        stroke: document.getElementById("stroke-input")?.value ?? "#000000",
        thickness: parseFloat(document.getElementById("thickness-input")?.value ?? 5),
        opacity: parseFloat(document.getElementById("opacity-input")?.value ?? 0.2)
    };
    let newTerritory = loadTerritory(newTerritoryData);
    document.getElementById('territory-list').appendChild(newTerritory.listElement);
    territories.push(newTerritory);

    recordChangeset([{
        id: newTerritory.id,
        data: null
    }]);

    documentChanged();
    selectTerritoryForEditing(newTerritory);
}

function getNewTerritoryNumber() {
    let number = territories.length + 1;

    while (territories.find(t => t.number === number)) {
        number++;
    }

    return number.toString();
}

/**
 * Moves the territory to a position in the list
 * @param {*} territory 
 * @param {*} beforeTerritory 
 */
function changeTerritoryOrder(territory, beforeTerritory) {

    let deleteIndex = deleteTerritory(territory);
    let insertIndex = beforeTerritory ? territories.findIndex(t => t.id === beforeTerritory.id) : territories.length;
    territories.splice(insertIndex, 0, territory); //insert
    
    // do not createTerritoryVisuals because it is suited for newly created territory, only move them
    territoriesSourceGeojson.features.splice(beforeTerritory ? territoriesSourceGeojson.features.findIndex(feature => feature.properties.id === beforeTerritory.id) : territoriesSourceGeojson.features.length, 0, territory.geojson);
    moveListElementToIndex(territory.listElement, insertIndex);


    recordChangeset([{
            index: deleteIndex,
            data: territory
        },{
            id: territory.id,
            data: null
    }]);

    documentChanged();

    selectTerritoryForEditing(territory);
}

/**
 * Records a changeset for undo/redo without saving the draft
 */
function recordChangeset(changeset) {
    redoStack = [];
    undoStack.push(changeset.reverse()); // changes should be in natural order, but we store them reversed for easier undoing
}

/**
 * Performs undo and saves the document
 */
function performUndo() {
    if (undoStack.length === 0) return;
    const changeset = undoStack.pop();
    // console.log("UNDO", changeset);
    redoStack.push(commitChangeset(changeset));
    documentChanged();
}

/**
 * Performs redo and saves the document
 */
function performRedo() {
    if (redoStack.length === 0) return;
    const changeset = redoStack.pop();
    // console.log("REDO", changeset);
    undoStack.push(commitChangeset(changeset));
    documentChanged();
}

function commitChangeset(changeset) {
    let inverseChangeset = [];
    let editedTerritoryId = null;

    for (let change of changeset) {
        if (change.id) {
            if (change.data === null) { // created territory
                let createdTerritory = territories.find(t => t.id === change.id);
                if (!createdTerritory) throw new Error("Territory not found for change commit");

                let index = deleteTerritory(createdTerritory);

                inverseChangeset.unshift({
                    index: index,
                    data: createdTerritory
                }); 
            } else { // changed territory
                let territory = territories.find(t => t.id === change.id);
                if (!territory) throw new Error("Territory not found for change commit");

                let previousData = {};
                for (let key in change.data) {
                    previousData[key] = territory[key];
                    territory[key] = change.data[key];
                }

                inverseChangeset.unshift({
                    id: territory.id,
                    data: previousData
                });
                editedTerritoryId = territory.id;
            }
        } else { // deleted territory
            let deletedTerritory = change.data;
            territories.splice(change.index, 0, deletedTerritory);
            createTerritoryVisuals(deletedTerritory);
            
            moveListElementToIndex(deletedTerritory.listElement, change.index);

            inverseChangeset.unshift({
                id: deletedTerritory.id,
                data: null
            });
            editedTerritoryId = deletedTerritory.id;
        }


    }

    // TODO: only update changd territories
    updateAllTerritories();
    if (editedTerritoryId) {
        const editedTerritory = territories.find(t => t.id === editedTerritoryId);
        selectTerritoryForEditing(editedTerritory);
    }

    documentChanged();

    return inverseChangeset;
}



function copyMarkers(markers) {
    return markers.map(marker => ({
        ...marker,
        coords: Array.from(marker.coords)
    }));
}

function createStandaloneMarker(markerData, territoryData) {
    const marker = new maplibregl.Marker({
        draggable: true,
        element: document.createElement('div'),
        className: 'point-marker standalone-marker'
    })
        .setLngLat(markerData.coords)
        .addTo(map);

    const item = { marker, markerData };

    marker.getElement().addEventListener('click', (event) => {
        event.stopPropagation();
    });

    marker.on('dragstart', () => {
        recordChangeset([{
            id: territoryData.id,
            data: { markers: copyMarkers(territoryData.markers) }
        }]);
    });

    marker.on('drag', () => {
        const lngLat = marker.getLngLat();
        markerData.coords = [lngLat.lng, lngLat.lat];
        updateTerritoriesSource();
        documentChanged();
    });

    marker.getElement().addEventListener('dblclick', (event) => {
        event.stopPropagation();

        recordChangeset([{
            id: territoryData.id,
            data: { markers: copyMarkers(territoryData.markers) }
        }]);

        const index = territoryData.markers.indexOf(markerData);
        if (index >= 0) territoryData.markers.splice(index, 1);

        marker.remove();
        editedTerritoryStandaloneMarkers.splice(editedTerritoryStandaloneMarkers.indexOf(item), 1);
        updateTerritoriesSource();
        documentChanged();
    });

    return item;
}

function addMarkerToTerritory(territory) {
    const center = map.getCenter();
    const markerData = {
        coords: [center.lng, center.lat]
    };

    recordChangeset([{
        id: territory.id,
        data: { markers: copyMarkers(territory.markers) }
    }]);

    territory.markers.push(markerData);
    editedTerritoryStandaloneMarkers.push(createStandaloneMarker(markerData, territory));
    updateTerritoriesSource();
    documentChanged();
}