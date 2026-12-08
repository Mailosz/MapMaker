function onloadInit() {
    updateProjectFileButtons();
    findDrafts();
    let popup = document.getElementById('project-popup');
    if (popup) {
        popup.showModal();
    }
}


function toggleShowLayer(layerName, show) {
    map.setLayoutProperty(layerName, 'visibility', show ? 'visible' : 'none');
}

function changeFillColor(color) {
    if (!editedTerritory) return;
    commitChangeset([{
        id: editedTerritory.id,
        data: {
            fill: color
        }
    }]);

    refreshTerritoryGeojson(editedTerritory);
    updateTerritoriesSource();
}

function changeStrokeColor(color) {
    if (!editedTerritory) return;
    commitChangeset([{
        id: editedTerritory.id,
        data: {
            stroke: color
        }
    }]);
    refreshTerritoryGeojson(editedTerritory);
    updateTerritoriesSource();
}

function changeStrokeWidth(width) {
    if (!editedTerritory) return;
    commitChangeset([{
        id: editedTerritory.id,
        data: {
            thickness: parseFloat(width)
        }
    }]);
    refreshTerritoryGeojson(editedTerritory);
    updateTerritoriesSource();
}

function changeOpacity(opacity) {
    if (!editedTerritory) return;
    commitChangeset([{
        id: editedTerritory.id,
        data: {
            opacity: parseFloat(opacity)
        }
    }]);
    refreshTerritoryGeojson(editedTerritory);
    updateTerritoriesSource();
}

function changeName(name) {
    if (!editedTerritory) return;
    commitChangeset([{
        id: editedTerritory.id,
        data: {
            name: name
        }
    }]);
    editedTerritory.listElement.setAttribute('label', `${editedTerritory.number} - ${editedTerritory.name}`);
}

function changeNumber(number) {
    if (!editedTerritory) return;
    commitChangeset([{
        id: editedTerritory.id,
        data: {
            number: parseInt(number)
        }
    }]);
    editedTerritory.listElement.setAttribute('label', `${editedTerritory.number} - ${editedTerritory.name}`);
}

function toggleEditMode(enabled) {
    document.body.classList.toggle('edit-mode');
}

function changeProjectName(name) {
    setProjectName(name);
    documentChanged();
}

function setProjectName(name) {
    currentProjectName = name;
    document.getElementById('project-name').value = name;
    window.document.title = name;
}


function closePopover(el) {
    const popup = el.closest('dialog,[popover]');
    if (popup.hasAttribute("popover")) {
        popup.hidePopover();
    } else {
        popup.close();
    }
}


let dragIndicator = null;
let draggedListItem = null;

function createListElement(territory) {
    let listElement = document.createElement('territory-list-item');
    listElement.territory = territory;
    territory.listElement = listElement;
    listElement.onclick = () => {
        selectTerritoryForEditing(territories.find(t => t.id === territory.id));
    };
    listElement.ondblclick = () => {
        map.fitBounds(territory.coords[0].reduce((bounds, coord) => {
            return bounds.extend(coord);
        }, new maplibregl.LngLatBounds(territory.coords[0][0], territory.coords[0][0])), {
            padding: 100
        });
    };
    
    listElement.addEventListener('checked-change', (event) => {
        const isChecked = event.detail.checked;
        
        commitChangeset([{
            id: territory.id,
            data: {
                visible: isChecked
            }
        }]);
        
        let showAll = document.getElementById("show-all");
        if (showAll) {
            showAll.isChecked = territories.every(t => t.listElement.checkbox.checked);
            showAll.indeterminate = !showAll.isChecked && territories.some(t => t.listElement.checkbox.checked);
        }
    });
    listElement.addEventListener('delete', () => {
        if (editedTerritory && editedTerritory.id === territory.id) {
            selectTerritoryForEditing(null);
        }
        let index = deleteTerritory(territory);
        recordChangeset([{
            index: index,
            data: territory
        }]);
        
        documentChanged();
    });
    
    listElement.addEventListener('edit', () => {
        openTerritoryProperties(territory);
    });

    listElement.addEventListener('card', () => {
        openCardForTerritory(territory);
    });

    listElement.addEventListener('add-polygon', () => {
        if (editedTerritory && editedTerritory.id === territory.id) {
            addPolygonToTerritory(territory);
        }
    });

    listElement.addEventListener('add-marker', () => {
        if (editedTerritory && editedTerritory.id === territory.id) {
            addMarkerToTerritory(territory);
        }
    });

    
    listElement.draggable = true;
    const removeDragIndicator = (event) => {
        if (dragIndicator) {
            dragIndicator.remove();
            dragIndicator = null;
        }
    }
    const createDragIndicator = (event) => {
        dragIndicator = document.createElement('div');
        dragIndicator.addEventListener('dragover', (event) => { event.preventDefault(); });
        dragIndicator.classList.add('drag-indicator');
    }
    listElement.addEventListener('dragstart', () => {
        removeDragIndicator();
        selectTerritoryForEditing(territories.find(t => t.id === territory.id));
        createDragIndicator();
        draggedListItem = listElement;
    });

    listElement.addEventListener('dragover', (event) => {
        if (!draggedListItem) return;
        event.preventDefault();
        const rect = event.currentTarget.getBoundingClientRect();
        const y = event.clientY - rect.top;
        if (!dragIndicator) {
            createDragIndicator();
        }
        if (y < rect.height / 2) {
            listElement.parentElement.insertBefore(dragIndicator, listElement);
        } else {
            listElement.parentElement.insertBefore(dragIndicator, listElement.nextSibling);
        }
    });

    listElement.addEventListener('dragend', ()=> {
        removeDragIndicator();
        draggedListItem = null;
    });
}

let list = document.getElementById('territory-list');
list.addEventListener('dragover', (event) => {
    if (!draggedListItem) return;
    event.preventDefault();
});
list.addEventListener('drop', (event) => {
    event.preventDefault();
    if (!draggedListItem || !dragIndicator) return;
    if (dragIndicator.parentElement !== list) return;
    changeTerritoryOrder(draggedListItem.territory, dragIndicator.nextSibling?.territory);
});

function moveListElementToIndex(territoryListElement, index) {
    const beforeElement = index >= list.children.length ? null : list.children[index];
    list.insertBefore(territoryListElement, beforeElement);
}


function openCardForTerritory(territory) {
    let dialog = document.createElement('dialog');
    dialog.classList.add('overlay');
    dialog.classList.add('territory-dialog');

    let optionsButton = document.createElement('button');
    optionsButton.classList.add('options-button');
    optionsButton.textContent = '⋯';
    dialog.appendChild(optionsButton);

    let optionsPopover = document.createElement('div');
    optionsPopover.popover = 'auto';
    optionsPopover.classList.add('overlay');
    optionsPopover.classList.add('menu');
    optionsPopover.id = `territory-view-options-${territory.id}`;
    optionsPopover.style.padding = '8px';

    optionsButton.setAttribute('popovertarget', optionsPopover.id);
    optionsButton.setAttribute('popovertargetaction', 'toggle');

    dialog.appendChild(optionsPopover);

    let buttonsContainer = document.createElement('div');
    buttonsContainer.classList.add('buttons-container');
    dialog.appendChild(buttonsContainer);

    let closeButton = document.createElement('button');
    closeButton.classList.add('close-button');
    closeButton.textContent = 'X';
    closeButton.onclick = () => dialog.close();
    buttonsContainer.appendChild(closeButton);

    document.body.appendChild(dialog);
    dialog.showModal();

    dialog.onclose = () => { dialog.remove(); }

    let card = document.createElement('territory-card');
    card.setAttribute('territory-id', territory.id);
    card.setAttribute('territory-name', territory.number);
    card.setAttribute('description', territory.name);
    card.setAttribute('editable', 'true');
    card.setAttribute('geojson', JSON.stringify([territory.geojson]));
    card.setAttribute('markers', JSON.stringify(territory.markers));
    card.setAttribute('hidden-layers', JSON.stringify(territory.hiddenLayers || []));

    const hiddenLayers = [...(territory.hiddenLayers || [])];
    let saveButton = null;
    const showSaveButton = () => {
        if (saveButton) return;

        saveButton = document.createElement('button');
        saveButton.classList.add('save-button');
        saveButton.textContent = '✓';
        saveButton.onclick = () => {
            commitChangeset([{
                id: territory.id,
                data: {
                    hiddenLayers: [...hiddenLayers],
                    view: card.getView()
                }
            }]);
            dialog.close();
        };
        buttonsContainer.appendChild(saveButton);
    };

    createLayerOptions(optionsPopover, hiddenLayers, (nextHiddenLayers) => {
        card.setAttribute('hidden-layers', JSON.stringify(nextHiddenLayers));
        showSaveButton();
    });

    card.setAttribute('center', JSON.stringify(getTeritoryCenter(territory)));
    card.setAttribute('zoom', JSON.stringify(getTerritoryZoom(territory)));
    card.setAttribute('bearing', JSON.stringify(getTerritoryBearing(territory)));
    card.setAttribute('pitch', JSON.stringify(getTerritoryPitch(territory)));
    dialog.appendChild(card);
    card.setAttribute('card-src', 'card.html');

    card.addEventListener('view-change', showSaveButton);

}

function getTeritoryCenter(territory) {
    if (territory.view?.center) {
        return territory.view.center;
    }

    let allCoords = territory.coords.reduce((acc, coords) => acc.concat(coords), []);
    let lats = allCoords.map(c => c[1]);
    let lngs = allCoords.map(c => c[0]);
    return [lngs.reduce((a, b) => a + b, 0) / lngs.length, lats.reduce((a, b) => a + b, 0) / lats.length];
}

function getTerritoryZoom(territory) {
    if (territory.view?.zoom) {
        return territory.view.zoom;
    }

    let allCoords = territory.coords.reduce((acc, coords) => acc.concat(coords), []);
    let lats = allCoords.map(c => c[1]);
    let lngs = allCoords.map(c => c[0]);
    let latDiff = Math.max(...lats) - Math.min(...lats);
    let lngDiff = Math.max(...lngs) - Math.min(...lngs);
    let maxDiff = Math.max(latDiff, lngDiff);
    return Math.log2(360 / maxDiff) - 1;
}

function getTerritoryBearing(territory) {
    if (territory.view?.bearing) {
        return territory.view.bearing;
    }
    return 0;
}

function getTerritoryPitch(territory) {
    if (territory.view?.pitch) {
        return territory.view.pitch;
    }
    return 0;
}

/**
 * 
 * @param {string} text 
 */
function searchTerritoryList(text) {

    text = text.trim().toLowerCase();

    for (let territory of territories) {

        if (!text) {
            territory.listElement.style.visibility = 'visible';
        } else {
            if (territory.number.toLowerCase().indexOf(text) !== -1 || territory.name.toLowerCase().indexOf(text) !== -1) {
                territory.listElement.style.visibility = 'visible';
            } else {
                territory.listElement.style.visibility = 'collapse';
            }
        }

    }

}

function searchPopoverToggle(event) {
    if (event.newState === "open") {
        searchTerritoryList(document.querySelector('#search-input').value);
        document.getElementById("territory-list-details").open = true;
    } else {
        searchTerritoryList("");
    }
}

const visibleLayerOptions = window.visibleLayerOptions = [
    { layers: ["building-number"], label: "Numery domów" },
    { layers: ["poi_r1"], label: "Wybrane miejsca" },
    { layers: ["poi_transit"], label: "Przystanki i parkingi" },
    { layers: ["label_other"], label: "Nazwy osiedli" },
    { layers: ["label_village"], label: "Nazwy wsi" },
    { layers: ["boundary_9", "boundary_3"], label: "Granice administracyjne" }
];

function toggleShowLayer(layerName, show) {
    map.setLayoutProperty(layerName, 'visibility', show ? 'visible' : 'none');
}

function createLayerOptions(container, hiddenLayers = null, onChange = null) {
    for (const option of visibleLayerOptions) {
        const label = document.createElement("label");
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = hiddenLayers === null
            ? true
            : !option.layers.some(layerName => hiddenLayers.includes(layerName));

        checkbox.addEventListener("change", () => {
            if (hiddenLayers === null) {
                for (const layerName of option.layers) {
                    toggleShowLayer(layerName, checkbox.checked);
                }
                return;
            }

            for (const layerName of option.layers) {
                if (checkbox.checked) {
                    const index = hiddenLayers.indexOf(layerName);
                    if (index >= 0) hiddenLayers.splice(index, 1);
                } else if (!hiddenLayers.includes(layerName)) {
                    hiddenLayers.push(layerName);
                }
            }

            if (onChange) onChange([...hiddenLayers]);
        });

        label.append(checkbox, ` ${option.label}`);
        container.appendChild(label);
    }
}

const layerOptionsContainer = document.getElementById("layer-options");
if (layerOptionsContainer) {
    createLayerOptions(layerOptionsContainer);
}

function openTerritoryProperties(territory) {
    let dialog = document.getElementById("territory-properties-popup");
    if (dialog) {
        dialog.showPopover();
    }
}