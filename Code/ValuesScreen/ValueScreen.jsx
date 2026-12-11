import useValueSearchTelemetry from '../Helper/useValueSearchTelemetry';
import {matchesItemName, useAliasVersion, correctQuery, tabFallbackOn, useSearchConfigVersion} from '../Helper/itemSearch';
import SearchCorrection from '../Helper/SearchCorrection';
import {reportSearchResults, reportSearchPick} from '../Helper/searchTelemetry';
import SearchEmptyState from '../Helper/SearchEmptyState';
import CatalogStatus from '../Helper/CatalogStatus';
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  TextInput,
  Image,
  FlatList,
  Modal,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { debounce } from '../Helper/debounce';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import config from '../Helper/Environment';
import { useGlobalState } from '../GlobelStats';
import { useHaptic } from '../Helper/HepticFeedBack';
import { useLocalState } from '../LocalGlobelStats';
import { useTranslation } from 'react-i18next';
import { ref, update } from '@react-native-firebase/database';
import { Menu, MenuOption, MenuOptions, MenuTrigger } from 'react-native-popup-menu';
import BannerAdComponent from '../Ads/bannerAds';
import { handleadoptme, handleMM2 } from '../SettingScreen/settinghelper';
import GlobalGroupInviteToast from './GlobalGroupInviteToast';
import MyValueChangesCard from './MyValueChangesCard';
import FruitDetailModal from './FruitDetailModal';
import { trackGrowthEvent } from '../Helper/growthAnalytics';

const ValueScreen = ({ selectedTheme, fromChat, selectedFruits, setSelectedFruits, onRequestClose, fromSetting, ownedPets, setOwnedPets, wishlistPets, setWishlistPets, owned }) => {
  const [searchText, setSearchText] = useState('');
  // Item detail screen (2026-12-11): { item, imageUrl } while open.
  const [detailTarget, setDetailTarget] = useState(null);
  // A tapped "Did you mean" chip refills the (uncontrolled) search box by
  // remounting it with that name.
  const [searchSeed, setSearchSeed] = useState({ key: 0, text: '' });
  const [selectedFilter, setSelectedFilter] = useState('All');
  const [filterDropdownVisible, setFilterDropdownVisible] = useState(false);
  const { analytics, isAdmin, reload, theme, proGranted } = useGlobalState();
  const { localState, toggleAd } = useLocalState()
  const isDarkMode = theme === 'dark'
  const styles = useMemo(() => getStyles(isDarkMode), [isDarkMode]);
  const [filteredData, setFilteredData] = useState([]);
  const [valuesData, setValuesData] = useState([]);
  const { t } = useTranslation();
  const filters = ['All', 'COMMON', 'UNCOMMON', 'RARE', 'LEGENDARY', 'MYTHICAL', 'GAME PASS', 'LIMITED'];
  const displayedFilter = selectedFilter === 'PREMIUM' ? 'GAME PASS' : selectedFilter;
  // Filter values are compared against item rarity; only the label is translated.
  const filterLabel = (f) => t(`values.value_screen.filter_${String(f).toLowerCase().replace(/\s+/g, '_')}`, { defaultValue: f });
  const formatName = (name) => name.replace(/^\+/, '').replace(/\s+/g, '-');
  const { triggerHapticFeedback } = useHaptic();
  const [selectedFruit, setSelectedFruit] = useState(null);
  const [isModalVisible, setIsModalVisible] = useState(false);
  const [refreshing, setRefreshing] = useState(false); // State for pull-to-refresh
  const [showAd1, setShowAd1] = useState(localState?.showAd1);
  const [chatSource, setChatSource] = useState('all'); // 'all' | 'mine' — chat picker source tab


  const editValuesRef = useRef({
    Value: '',
    Permanent: '',
    Biliprice: '',
    Robuxprice: '',
  });

  const openEditModal = (fruit) => {
    if (!fruit) return;
    setSelectedFruit(fruit);

    // Store values in ref, NOT state
    editValuesRef.current = {
      Value: fruit.Value.toString(),
      Permanent: fruit.Permanent.toString(),
      Biliprice: fruit.Biliprice.toString(),
      Robuxprice: fruit.Robuxprice.toString(),
    };

    setIsModalVisible(true);
  };

  const handleRefresh = async () => {
    setRefreshing(true);

    try {
      const refreshed = await reload();
      if (refreshed === false) throw new Error('Catalog refresh incomplete'); // Re-fetch stock data
    } catch (error) {
      console.error('Error refreshing data:', error);
    } finally {
      setRefreshing(false);
    }
  };


  // const updateFruitData = () => {
  //   if (!selectedFruit || !selectedFruit.Name) {
  //     console.error("❌ No fruit selected for update or missing Name property");
  //     return;
  //   }

  //   let localData = localState.data;

  //   // Ensure localState.data is parsed correctly if it's a string
  //   if (typeof localData === "string") {
  //     try {
  //       localData = JSON.parse(localData);
  //     } catch (error) {
  //       console.error("❌ Failed to parse localState.data as JSON", error, localData);
  //       return;
  //     }
  //   }

  //   // Check again to ensure it's a valid object
  //   if (!localData || typeof localData !== "object" || Array.isArray(localData)) {
  //     console.error("❌ localState.data is missing or not a valid object", localData);
  //     return;
  //   }

  //   // Find the correct record key (case-insensitive match)
  //   const recordKey = Object.keys(localData).find(key => {
  //     const record = localData[key];

  //     if (!record || !record.Name) {
  //       console.warn(`⚠️ Skipping record ${key} due to missing Name field`, record);
  //       return false;
  //     }

  //     return record.Name.trim().toLowerCase() === selectedFruit.Name.trim().toLowerCase();
  //   });

  //   if (!recordKey) {
  //     console.error(`❌ Error: Record key not found for ${selectedFruit.Name}`);
  //     return;
  //   }

  //   // Ensure values are valid before updating
  //   const updatedValues = {
  //     Value: isNaN(Number(editValuesRef.current.Value)) ? 0 : Number(editValuesRef.current.Value),
  //     Permanent: isNaN(Number(editValuesRef.current.Permanent)) ? 0 : Number(editValuesRef.current.Permanent),
  //     Biliprice: isNaN(Number(editValuesRef.current.Biliprice)) ? 0 : Number(editValuesRef.current.Biliprice),
  //     Robuxprice: editValuesRef.current.Robuxprice || "N/A",
  //   };

  //   // Reference to the correct Firebase record
  //   const fruitRef = ref(appdatabase, `/fruit_data/${recordKey}`);

  //   update(fruitRef, updatedValues)
  //     .then(() => {
  //       setIsModalVisible(false);
  //     })
  //     .catch((error) => {
  //       console.error("❌ Error updating fruit:", error);
  //     });
  // };
  const applyFilter = (filter) => {
    setSelectedFilter(filter);
  };
  useEffect(() => {
    // Toggle the ad state when the screen is mounted
    const newAdState = toggleAd();
    setShowAd1(newAdState);
  }, []);

  // const CustomAd = () => (
  //   <View style={styles.adContainer}>
  //     <View style={styles.adContent}>
  //       <Image
  //         source={require('../../assets/adoptme.png')} // Replace with your ad icon
  //         style={styles.adIcon}
  //       />
  //       <View>
  //         <Text style={styles.adTitle}>ADOPT ME Values</Text>
  //         <Text style={styles.tryNowText}>Try Our other app</Text>
  //       </View>
  //     </View>
  //     <TouchableOpacity style={styles.downloadButton} onPress={() => {
  //           handleadoptme(); triggerHapticFeedback('impactLight');
  //         }}>
  //       <Text style={styles.downloadButtonText}>Download</Text>
  //     </TouchableOpacity>
  //   </View>
  // );
  // const CustomAd2 = () => (
  //   <View style={styles.adContainer}>
  //     <View style={styles.adContent}>
  //       <Image
  //         source={require('../../assets/logo2.png')} // Replace with your ad icon
  //         style={styles.adIcon}
  //       />
  //       <View>
  //         <Text style={styles.adTitle}>MM2 Values</Text>
  //         <Text style={styles.tryNowText}>Try Our other app</Text>
  //       </View>
  //     </View>
  //     <TouchableOpacity style={styles.downloadButton} onPress={() => {
  //       handleMM2(); triggerHapticFeedback('impactLight');
  //     }}>
  //       <Text style={styles.downloadButtonText}>Download</Text>
  //     </TouchableOpacity>
  //   </View>
  // );

  useEffect(() => {
    if (localState.data) {
      try {
        // ✅ Ensure it's a string before parsing
        const parsedValues = typeof localState.data === 'string' ? JSON.parse(localState.data) : localState.data;

        if (typeof parsedValues !== 'object' || parsedValues === null) {
          throw new Error('Parsed data is not a valid object');
        }

        setValuesData(Object.values(parsedValues));
      } catch (error) {
        // Log the size, not the whole catalogue string.
        console.error("❌ Error parsing data:", error?.message || error, "length:", String(localState.data).length);
        setValuesData([]); // Fallback to empty array
      }
    }
  }, [localState.data]);



  const handleFilterChange = (filter) => {
    triggerHapticFeedback('impactLight');
    setSelectedFilter(filter === 'GAME PASS' ? 'PREMIUM' : filter);
    setFilterDropdownVisible(false);
  };

  const handleSearchChange = debounce((text) => {
    setSearchText(text);
  }, 300);
  const closeDrawer = () => {
    setFilterDropdownVisible(false);
  };
  // Remote alias lists (Spanish/Arabic/Portuguese names) can arrive after the
  // first render; re-filter when they do.
  const aliasVersion = useAliasVersion();
  const searchCfgVersion = useSearchConfigVersion();
  const catalogNames = useMemo(
    () => valuesData.map((it) => it?.name).filter(Boolean),
    [valuesData],
  );
  // Auto-correct ("lighting" -> Lightning) only when nothing matches at all (CDN config).
  const valFix = useMemo(
    () => correctQuery(searchText, catalogNames),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [searchText, catalogNames, aliasVersion, searchCfgVersion],
  );
  const [valAllTabs, setValAllTabs] = useState(false);
  useEffect(() => {
    if (!Array.isArray(valuesData) || valuesData.length === 0) {
      setFilteredData([]);
      setValAllTabs(false);
      return;
    }

    const pass = (anyFilter) => valuesData.filter((item) => {
      if (!item?.name) return false;

      const itemType =
        item?.rarity == 'gamepass' ? 'GAME PASS' : item?.rarity?.toUpperCase();
      return (
        matchesItemName(item.name, valFix.q) &&
        (anyFilter || selectedFilter === 'All' || itemType === selectedFilter)
      );
    });
    let filtered = pass(false);
    // Nothing under the chosen filter but the item exists elsewhere: show it
    // (config tabs.fallback).
    let allTabs = false;
    if (!filtered.length && selectedFilter !== 'All' && valFix.q.trim() && tabFallbackOn()) {
      filtered = pass(true);
      allTabs = filtered.length > 0;
    }

    setFilteredData(filtered);
    setValAllTabs(allTabs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aliasVersion, searchCfgVersion, valuesData, valFix.q, selectedFilter]);

  useValueSearchTelemetry(searchText, filteredData.length, valuesData.length);

  // ── Chat picker "My Items" tab ──
  // Names the user owns (localState.ownedFruits, shape { name, type, ... }),
  // mirrored from the My Stuff screen. Used to filter the catalog down to the
  // user's inventory so they can quickly pick items to send in chat.
  const ownedNameSet = useMemo(() => {
    const owned = Array.isArray(localState.ownedFruits) ? localState.ownedFruits : [];
    return new Set(owned.map((f) => (f?.name || '').toLowerCase()).filter(Boolean));
  }, [localState.ownedFruits]);
  const ownedCount = ownedNameSet.size;

  // "Your items that changed" (MyValueChangesCard): the player's own lists,
  // read from the phone — owned from My Stuff + the profile, plus the wishlist.
  const myOwnedItems = useMemo(() => [
    ...(Array.isArray(localState.ownedFruits) ? localState.ownedFruits : []),
    ...(Array.isArray(localState.profileOwnedFruits) ? localState.profileOwnedFruits : []),
  ], [localState.ownedFruits, localState.profileOwnedFruits]);
  const myWishlistItems = Array.isArray(localState.wishlistFruits) ? localState.wishlistFruits : null;
  const showMyChanges = !fromChat && !fromSetting && !searchText;

  // Default the chat picker to "My Items" when the user has an inventory.
  useEffect(() => {
    if (fromChat) setChatSource(ownedCount > 0 ? 'mine' : 'all');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromChat]);

  const displayedData = useMemo(() => {
    if (fromChat && chatSource === 'mine') {
      return filteredData.filter((item) => ownedNameSet.has((item?.name || '').toLowerCase()));
    }
    return filteredData;
  }, [fromChat, chatSource, filteredData, ownedNameSet]);

  // Missed searches feed the alias lists (searchTelemetry.js). Only the
  // catalogue view counts; the chat "My Items" tab searches the player's own items.
  const searchScreen = fromChat ? 'values_chat' : fromSetting ? 'values_mystuff' : 'values';
  const showingMine = fromChat && chatSource === 'mine';
  useEffect(() => {
    if (showingMine || !valuesData.length) return;
    reportSearchResults(searchScreen, searchText, filteredData.length, valFix.to);
  }, [searchText, filteredData.length, valuesData.length, searchScreen, showingMine, valFix.to]);
  // const EditFruitModal = () => (
  //   <Modal visible={isModalVisible} transparent={true} animationType="slide">
  //     <View style={styles.modalContainer}>
  //       <Text style={styles.modalTitle}>Edit {selectedFruit?.name}</Text>

  //       <TextInput
  //         style={styles.input}
  //         defaultValue={editValuesRef.current.Value}
  //         onChangeText={(text) => (editValuesRef.current.Value = text)}
  //         keyboardType="numeric"
  //         placeholder="Value"
  //       />

  //       <TextInput
  //         style={styles.input}
  //         defaultValue={editValuesRef.current.Permanent}
  //         onChangeText={(text) => (editValuesRef.current.Permanent = text)}
  //         keyboardType="numeric"
  //         placeholder="Permanent Value"
  //       />

  //       <TextInput
  //         style={styles.input}
  //         defaultValue={editValuesRef.current.Biliprice}
  //         onChangeText={(text) => (editValuesRef.current.Biliprice = text)}
  //         keyboardType="numeric"
  //         placeholder="Beli Price"
  //       />

  //       <TextInput
  //         style={styles.input}
  //         defaultValue={editValuesRef.current.Robuxprice}
  //         onChangeText={(text) => (editValuesRef.current.Robuxprice = text)}
  //         keyboardType="default"
  //         placeholder="Robux Price"
  //       />


  //       <TouchableOpacity style={styles.saveButton}>
  //         <Text style={styles.saveButtonText}>Save Changes</Text>
  //       </TouchableOpacity>

  //       <TouchableOpacity onPress={() => setIsModalVisible(false)} style={styles.cencelButton}>
  //         <Text style={styles.saveButtonText}>Cancel</Text>
  //       </TouchableOpacity>
  //     </View>
  //   </Modal>
  // );

  const selectedList = useMemo(() => {
    if (fromChat) {
      return selectedFruits || [];
    }
    if (fromSetting) {
      return owned ? (ownedPets || []) : (wishlistPets || []);
    }
    return [];
  }, [fromChat, fromSetting, owned, selectedFruits, ownedPets, wishlistPets]);

  const handleRemoveSelected = useCallback(
    (index) => {
      if (fromChat) {
        setSelectedFruits?.((prev = []) => prev.filter((_, i) => i !== index));
      } else if (fromSetting) {
        if (owned) {
          setOwnedPets?.((prev = []) => prev.filter((_, i) => i !== index));
        } else {
          setWishlistPets?.((prev = []) => prev.filter((_, i) => i !== index));
        }
      }
    },
    [fromChat, fromSetting, owned, setSelectedFruits, setOwnedPets, setWishlistPets]
  );
  const handlePress = (item, type) => {
    // console.log(type)
    if (searchText) reportSearchPick(searchScreen, item.name, searchText);
    const fruitObj = {
      // Name: item.Name ?? item.name,
      name: item.name,
      value: type === 'n' ? Number(item.value) : Number(item.permValue),
      type: type,
      // valueType: itemSelection.valueType,
      // imag/eUrl,
      id: item.id,
    };

    // 👉 From chat: always add another copy (max 4 fruits)
    if (fromChat) {
      setSelectedFruits(prev => {
        const currentList = prev || [];
        if (currentList.length >= 4) {
          return currentList; // Don't add if already at max
        }
        return [...currentList, fruitObj];
      });
    }

    // 👉 From settings: always add another copy
    if (fromSetting) {
      if (owned) {
        setOwnedPets(prev => [...(prev || []), fruitObj]);
      } else {
        setWishlistPets(prev => [...(prev || []), fruitObj]);
      }
    }
  };


  // Browse mode: "View details" / a tap on the card opens the item detail screen.
  const isBrowse = !fromChat && !fromSetting;
  const openDetails = (item) => {
    if (searchText) reportSearchPick(searchScreen, item.name, searchText);
    trackGrowthEvent('item_detail_open', { source: 'values' });
    setDetailTarget({ item, imageUrl: `https://bloxfruitscalc.com/wp-content/uploads/2024/09/${formatName(item.name)}_Icon.webp` });
  };
  const renderDetailsButton = (item) => (
    <TouchableOpacity style={styles.detailsBtn} onPress={() => openDetails(item)} activeOpacity={0.85} accessibilityRole="button">
      <Text style={styles.detailsBtnText}>{t('values.detail.view_details')}</Text>
      <Icon name="chevron-forward" size={15} color={isDarkMode ? '#c9c2ff' : config.colors.primary} />
    </TouchableOpacity>
  );

  // ── Alternate item renderer (non-Noman) ──
  const renderItemAlt = React.useCallback(({ item }) => (
    <TouchableOpacity style={styles.altCard} disabled={!isBrowse} onPress={() => openDetails(item)} activeOpacity={0.9}>
      {/* Top row: icon, name, rarity */}
      <View style={styles.altCardTop}>
        <Image resizeMethod="resize"
          source={{ uri: `https://bloxfruitscalc.com/wp-content/uploads/2024/09/${formatName(item.name)}_Icon.webp` }}
          style={styles.altCardIcon}
          resizeMode="cover"
        />
        <View style={styles.altCardNameWrap}>
          <Text style={styles.altCardName}>{item.name}</Text>
          <View style={styles.altCardPriceRow}>
            <Text style={styles.altCardPriceText}>{t('values.value_screen.robux_short', { price: Number(item?.robux).toLocaleString() })}</Text>
            <Text style={styles.altCardPriceText}>  {t('values.value_screen.beli_short', { price: Number(item?.beli).toLocaleString() })}</Text>
          </View>
        </View>
        <View style={styles.altRarityPill}>
          <Text style={styles.altRarityText}>{item.rarity}</Text>
        </View>
      </View>

      {/* Stats row: horizontal inline pills */}
      <View style={styles.altStatsRow}>
        <View style={styles.altStatPill}>
          <Text style={styles.altStatLabel}>{t('values.value_screen.value')}</Text>
          <Text style={styles.altStatValue}>${item?.value ? Number(item?.value).toLocaleString() : t('values.value_screen.na')}</Text>
        </View>
        <View style={styles.altStatPill}>
          <Text style={styles.altStatLabel}>{t('values.value_screen.demand')}</Text>
          <Text style={styles.altStatValue}>{item?.demand || t('values.value_screen.na')}</Text>
        </View>
        <View style={styles.altStatPill}>
          <Text style={styles.altStatLabel}>{t('values.value_screen.status')}</Text>
          <Text style={styles.altStatValue}>{item?.physicalStatus || t('values.value_screen.na')}</Text>
        </View>
      </View>

      {/* Perm stats row */}
      <View style={styles.altStatsRow}>
        <View style={[styles.altStatPill, { backgroundColor: isDarkMode ? '#2a2a1a' : '#fff8e0' }]}>
          <Text style={styles.altStatLabel}>{t('values.value_screen.perm_val')}</Text>
          <Text style={styles.altStatValue}>${item?.permValue ? Number(item?.permValue).toLocaleString() : t('values.value_screen.na')}</Text>
        </View>
        <View style={[styles.altStatPill, { backgroundColor: isDarkMode ? '#2a2a1a' : '#fff8e0' }]}>
          <Text style={styles.altStatLabel}>{t('values.value_screen.p_demand')}</Text>
          <Text style={styles.altStatValue}>{item?.permDemand || t('values.value_screen.na')}</Text>
        </View>
        <View style={[styles.altStatPill, { backgroundColor: isDarkMode ? '#2a2a1a' : '#fff8e0' }]}>
          <Text style={styles.altStatLabel}>{t('values.value_screen.p_status')}</Text>
          <Text style={styles.altStatValue}>{item?.permanentStatus || t('values.value_screen.na')}</Text>
        </View>
      </View>

      {/* Type & best used for */}
      {!fromChat && !fromSetting && (
        <View style={styles.altTypeRow}>
          <Text style={styles.altTypeLabel}>{t('values.value_screen.type_label')} <Text style={styles.altTypeValue}>{item.type || t('values.value_screen.na')}</Text></Text>
          <Text style={styles.altTypeLabel}>{t('values.value_screen.best_for_label')} <Text style={styles.altTypeValue}>{item.bestUsedFor || t('values.value_screen.na')}</Text></Text>
        </View>
      )}
      {isBrowse && renderDetailsButton(item)}

      {/* Chat/Setting select buttons */}
      {(fromChat || fromSetting) && (
        <View style={styles.altSelectRow}>
          <TouchableOpacity style={styles.altSelectBtn} onPress={() => handlePress(item, 'n')}>
            <Text style={styles.altSelectText}>{t('values.value_screen.select_normal')}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.altSelectBtn, { backgroundColor: '#e1a900' }]} onPress={() => handlePress(item, 'p')}>
            <Text style={styles.altSelectText}>{t('values.value_screen.select_permanent')}</Text>
          </TouchableOpacity>
        </View>
      )}
    </TouchableOpacity>
  ));

  const renderItem = React.useCallback(({ item }) => (
    <TouchableOpacity style={styles.itemContainer} disabled={!isBrowse} onPress={() => openDetails(item)} activeOpacity={0.9}>
      <View style={styles.headerContainer}>
        <View style={styles.imageContainer}>
          <Image resizeMethod="resize"
            source={{ uri: `https://bloxfruitscalc.com/wp-content/uploads/2024/09/${formatName(item.name)}_Icon.webp` }}
            style={styles.icon}
            resizeMode="cover"
          />

          <View>
            <Text style={styles.name}>{item.name}</Text>
            <Text style={styles.value}> {t('values.value_screen.robux_price', { price: Number(item?.robux).toLocaleString() })}</Text>
            <Text style={styles.value}> {t('values.value_screen.beli_price', { price: Number(item?.beli).toLocaleString() })}</Text>

          </View>
        </View>

        <View>

        </View>
        <View>
          <Text style={styles.rarity}>{item.rarity}</Text>
        </View>

      </View>
      <View style={styles.headerContainer}>
        <View style={styles.pointsBox}>
          <View style={styles.rowcenter}>
            <Text style={styles.headertext}>{t('values.value_screen.value_colon')} </Text>
            <Text style={styles.value}>${item?.value ? Number(item?.value).toLocaleString() : t('values.value_screen.na')} </Text>
          </View>
          <View style={styles.rowcenter}>
            <Text style={styles.headertext}>{t('values.value_screen.status_colon')} </Text>
            <Text style={styles.value}>{item?.physicalStatus ? item?.physicalStatus : t('values.value_screen.na')} </Text>
          </View>
          <View style={styles.rowcenter}>
            <Text style={styles.headertext}>{t('values.value_screen.demand_colon')} </Text>
            <Text style={styles.value}>{item?.demand ? item?.demand : t('values.value_screen.na')} </Text>
          </View>
        </View>

        <View style={styles.pointsBox}>
          <View style={styles.rowcenter}>
            <Text style={styles.headertext}>{t('values.value_screen.perm_value_colon')} </Text>
            <Text style={styles.value}>${item?.permValue ? Number(item?.permValue).toLocaleString() : t('values.value_screen.na')}</Text>
          </View>
          <View style={styles.rowcenter}>
            <Text style={styles.headertext}>{t('values.value_screen.perm_status_colon')} </Text>
            <Text style={styles.value}>{item?.permanentStatus ? item?.permanentStatus : t('values.value_screen.na')}</Text>
          </View>
          <View style={styles.rowcenter}>
            <Text style={styles.headertext}>{t('values.value_screen.perm_demand_colon')} </Text>
            <Text style={styles.value}>{item?.permDemand ? item?.permDemand : t('values.value_screen.na')}</Text>
          </View>

        </View>


      </View>
      {!fromChat && !fromSetting && <View style={{ backgroundColor: isDarkMode ? '#34495E' : '#CCCCFF', width: '100%', borderRadius: 8, padding: 10, marginTop: 10 }}>
        <View style={styles.rowcenter}>
          <Text style={styles.headertext}>{t('values.value_screen.type_caps')} </Text>
          <Text style={styles.value}>{item.type ? item.type : t('values.value_screen.na')} </Text>
        </View>
        <View style={styles.rowcenter}>
          <Text style={styles.headertext}>{t('values.value_screen.best_used_for_caps')}</Text>
          <Text style={styles.value}>{item.bestUsedFor ? item.bestUsedFor : t('values.value_screen.na')} </Text>

        </View>
        <View style={styles.rowcenter}>
          {/* <Text style={styles.headertext}>AWAKENING PRICE (Fragments)</Text> */}
        </View>

        {/* <View style={styles.rowcenter}>
  {["X", "V", "Z", "F", "C"].map((key) => {
    const value = item.fragments?.[key.toLowerCase()] ?? "N/A"; // ✅ Prevent undefined values
    return (
      <Text key={key} style={[styles.value, { paddingRight: 10 }]}>{key}: {value}</Text>
    );
  })}
</View>

<Text style={styles.value}>
  Total Price: {Object.values(item.fragments || {}).reduce((sum, val) => sum + (val || 0), 0)}
</Text> */}



      </View>}
      {isBrowse && renderDetailsButton(item)}
      {(fromChat || fromSetting) && <View style={styles.headerContainer}>
        <TouchableOpacity style={[styles.pointsBox, { backgroundColor: config.colors.hasBlockGreen }]} onPress={() => handlePress(item, 'n')}>
          <Text style={{ fontWeight: 'bold', alignSelf: 'center' }}>{t('values.value_screen.select_normal')}</Text>
        </TouchableOpacity>

        <TouchableOpacity style={[styles.pointsBox, { backgroundColor: '#FFD700' }]} onPress={() => handlePress(item, 'p')}>
          <Text style={{ fontWeight: 'bold', alignSelf: 'center' }}>{t('values.value_screen.select_permenenet')}</Text>
        </TouchableOpacity>



      </View>}

      <View style={styles.devider}></View>

    </TouchableOpacity>
  ));






  return (
    <>
      <GestureHandlerRootView>

        <View style={styles.container}>
          <CatalogStatus />
          {/* <Text style={[styles.description, { color: selectedTheme.colors.text }]}>
            {t("value.description")}
          </Text> */}
          {/* {showAd1 ? (
            <CustomAd />
          ) : (
            <CustomAd2 />
          )} */}

          {(fromChat || fromSetting) && selectedList?.length > 0 && (
            <View style={styles.selectedPetsSection}>
              <View style={styles.selectedPetsHeader}>
                <Text style={styles.selectedPetsTitle}>
                  {fromChat
                    ? t('values.value_screen.selected_pets')
                    : owned
                      ? t('values.value_screen.owned_pets')
                      : t('values.value_screen.wishlist')}
                </Text>

                <Text style={styles.selectedPetsCount}>
                  {selectedList.length}
                </Text>
              </View>

              <FlatList
                horizontal
                data={selectedList}
                keyExtractor={(item, index) => `${item.id || item.name}-${index}`}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.selectedPetsList}
                renderItem={({ item, index }) => (
                  <TouchableOpacity style={styles.selectedPetCard} onPress={() => handleRemoveSelected(index)}>
                    <Image resizeMethod="resize"
                      source={{ uri: `https://bloxfruitscalc.com/wp-content/uploads/2024/${item.type === 'n' ? '09' : '08'}/${formatName(item.name)}_Icon.webp` }}
                      style={styles.selectedPetImage}
                    />
                    <Text
                      style={styles.selectedPetName}
                      numberOfLines={1}
                    >
                      {item.name}
                    </Text>

                    <View
                      style={styles.removePetButton}

                    >
                      <Icon name="close" size={8} color="#fff" />
                    </View>
                  </TouchableOpacity>
                )}
              />
            </View>
          )}

          {fromChat && (
            <View style={styles.chatSourceToggle}>
              <TouchableOpacity
                style={[styles.chatSourceBtn, chatSource === 'mine' && styles.chatSourceBtnActive]}
                onPress={() => { triggerHapticFeedback('impactLight'); setChatSource('mine'); }}
                activeOpacity={0.85}
              >
                <Text style={[styles.chatSourceText, chatSource === 'mine' && styles.chatSourceTextActive]}>
                  {`${t('home.picker_my_items')}${ownedCount ? ` (${ownedCount})` : ''}`}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.chatSourceBtn, chatSource === 'all' && styles.chatSourceBtnActive]}
                onPress={() => { triggerHapticFeedback('impactLight'); setChatSource('all'); }}
                activeOpacity={0.85}
              >
                <Text style={[styles.chatSourceText, chatSource === 'all' && styles.chatSourceTextActive]}>
                  {t('home.picker_all')}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          <View style={styles.searchFilterContainer}>
            <TextInput
              key={searchSeed.key}
              defaultValue={searchSeed.text}
              style={styles.searchInput}
              placeholder={t('value.search_placeholder')}
              placeholderTextColor="#888"
              onChangeText={handleSearchChange}

            />
            {!fromChat && !fromSetting && <Menu>
              <MenuTrigger onPress={() => { }}>
                <View style={styles.filterButton}>
                  <Text style={styles.filterText}>{filterLabel(displayedFilter)}</Text>
                  <Icon name="chevron-down-outline" size={18} color="white" />
                </View>
              </MenuTrigger>

              <MenuOptions customStyles={{ optionsContainer: styles.menuOptions }}>
                {filters.map((filter) => (
                  <MenuOption
                    key={filter}
                    onSelect={() => {
                      applyFilter(filter);
                    }}
                  >
                    <Text style={[styles.filterOptionText, selectedFilter === filter && styles.selectedOption]}>
                      {filterLabel(filter)}
                    </Text>
                  </MenuOption>
                ))}
              </MenuOptions>
            </Menu>}
            {selectedFruits?.length > 0 && <TouchableOpacity
              style={[styles.filterButton, { backgroundColor: 'purple' }]}
              onPress={onRequestClose}
            >
              <Text style={styles.filterText}>
                {t('values.value_screen.done')}
              </Text>
            </TouchableOpacity>}
          </View>







          {!showingMine && displayedData.length > 0 && (valFix.to || valAllTabs) ? (
            <SearchCorrection to={valFix.to} allTabs={valAllTabs} isDarkMode={isDarkMode} />
          ) : null}
          {displayedData.length > 0 ? (
            <>
              <FlatList
                data={displayedData}
                keyExtractor={(item) => item.name}
                renderItem={config.isNoman ? renderItem : renderItemAlt}
                showsVerticalScrollIndicator={false}
                removeClippedSubviews={false}
                numColumns={1}
                refreshing={refreshing}
                onRefresh={handleRefresh}
                initialNumToRender={10}
                maxToRenderPerBatch={8}
                windowSize={5}
                updateCellsBatchingPeriod={100}
                ListHeaderComponent={showMyChanges
                  ? <MyValueChangesCard owned={myOwnedItems} wishlist={myWishlistItems} isDarkMode={isDarkMode} />
                  : null}
              />
              {/* {isModalVisible && selectedFruit && <EditFruitModal />} */}
            </>
          ) : (fromChat && chatSource === 'mine') ? (
            <View style={styles.chatEmptyMine}>
              <Text style={[styles.description, { textAlign: 'center', color: 'gray' }]}>
                {ownedCount === 0
                  ? t('home.picker_empty')
                  : t('values.value_screen.no_matching_owned')}
              </Text>
              <TouchableOpacity
                style={[styles.filterButton, { backgroundColor: config.colors.primary, marginTop: 14, alignSelf: 'center' }]}
                onPress={() => setChatSource('all')}
                activeOpacity={0.85}
              >
                <Text style={styles.filterText}>{t('home.picker_browse_all')}</Text>
              </TouchableOpacity>
            </View>
          ) : searchText.trim() ? (
            <SearchEmptyState
              query={searchText}
              names={catalogNames}
              screen={searchScreen}
              isDarkMode={isDarkMode}
              onPickName={(name) => {
                setSearchSeed((prev) => ({ key: prev.key + 1, text: name }));
                setSearchText(name);
              }}
            />
          ) : (
            <Text style={[styles.description, { textAlign: 'center', marginTop: 20, color: 'gray' }]}>
              {t("value.no_results")}
            </Text>
          )
          }

        </View>
        <FruitDetailModal
          visible={!!detailTarget}
          item={detailTarget?.item}
          imageUrl={detailTarget?.imageUrl}
          isDarkMode={isDarkMode}
          onClose={() => setDetailTarget(null)}
        />
      </GestureHandlerRootView>
      {/* {(!localState.isPro && !proGranted) && <BannerAdComponent/>} */}

      {/* {!localState.isPro && <View style={{ alignSelf: 'center' }}>
        {isAdVisible && (
          <BannerAd
            unitId={bannerAdUnitId}
            size={BannerAdSize.ANCHORED_ADAPTIVE_BANNER}
            onAdLoaded={() => setIsAdVisible(true)}
            onAdFailedToLoad={() => setIsAdVisible(false)}
            requestOptions={{
              requestNonPersonalizedAdsOnly: true,
            }}
          />
        )}
      </View>} */}
      {/* 👥 Global Group Invite Toast - Shows when user receives a group invitation */}
      <GlobalGroupInviteToast />
    </>
  );
};
export const getStyles = (isDarkMode) =>
  StyleSheet.create({
    container: { paddingHorizontal: 8, marginHorizontal: 2, flex: 1, paddingTop: 10 },
    // ── Chat picker "My Items" / "All" tabs ──
    chatSourceToggle: {
      flexDirection: 'row',
      backgroundColor: isDarkMode ? 'rgba(255,255,255,0.06)' : '#eef1f6',
      borderRadius: 10,
      padding: 3,
      marginTop: 4,
    },
    chatSourceBtn: {
      flex: 1,
      paddingVertical: 8,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
    },
    chatSourceBtnActive: {
      backgroundColor: config.colors.primary,
    },
    chatSourceText: {
      fontSize: 13,
      fontWeight: '600',
      color: isDarkMode ? '#b8c2d0' : '#5b6472',
    },
    chatSourceTextActive: {
      color: 'white',
      fontWeight: '700',
    },
    chatEmptyMine: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 28,
      paddingHorizontal: 20,
    },
    searchFilterContainer: { flexDirection: 'row', marginVertical: 5, alignItems: 'center' },
    searchInput: {
      height: 40,
      borderColor: isDarkMode ? config.colors.primary : 'white',
      backgroundColor: isDarkMode ? '#1e1e1e' : '#ffffff',

      borderWidth: 1,
      borderRadius: 5,
      marginVertical: 8,
      paddingHorizontal: 10,
      color: isDarkMode ? 'white' : 'black',
      flex: 1,
      borderRadius: 10, marginRight: 10 // Ensure smooth corners
    },
    filterDropdown: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#E0E0E0', padding: 10, borderRadius: 10, height: 40, marginLeft: 10 },
    filterOption: { padding: 10, borderBottomWidth: 1, borderBottomColor: '#E0E0E0' },
    filterTextOption: { fontSize: 12 },
    // itemContainer: { alignItems: 'flex-start', backgroundColor: 'red', borderRadius: 10, padding: 10, 
    //    width: '100%', marginVertical: 5 },
    icon: { width: 50, height: 50, borderRadius: 5, marginRight: 10 },
    infoContainer: { flex: 1 },
    name: {
      fontSize: 16, fontWeight: 'bold',
      color: isDarkMode ? '#fff' : '#000',
      lineHeight: 18,
    },
    value: {
      fontSize: 10,
      color: isDarkMode ? '#fff' : '#000',
      lineHeight: 14,
    },
    permanentValue: {
      fontSize: 10, color: 'white', lineHeight: 14,
    },
    beliPrice: {
      fontSize: 10, color: 'white', lineHeight: 14,
    },
    robuxPrice: {
      fontSize: 10, color: 'white', lineHeight: 14,
    },
    // statusContainer: { alignItems: 'left', alignSelf: 'flex-end', position: 'absolute', bottom: 0 },
    status: {
      paddingHorizontal: 8, paddingVertical: 4, borderTopLeftRadius: 10, borderBottomRightRadius: 10, color: '#FFF', fontSize: 12, fontWeight: 'bold'
    },
    filterText: { fontSize: 14, marginRight: 5 },
    description: {
      fontSize: 14, lineHeight: 18, marginVertical: 10,
    },
    loadingIndicator: { marginVertical: 20, alignSelf: 'center' },
    containerBannerAd: {
      justifyContent: 'center',
      alignItems: 'center',
    },

    row: {
      justifyContent: 'space-between', // Space items evenly in a row
      marginVertical: 10, // Add vertical spacing between rows
    },
    imageContainer: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      // flex: 1,
      alignItems: 'center',

    },
    headerContainer: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      flex: 1,
      alignItems: 'center',
      width: '100%',
      marginBottom: 3

    },
    detailsBtn: {
      alignSelf: 'stretch',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      marginTop: 10,
      paddingVertical: 8,
      borderRadius: 8,
      borderWidth: 1.5,
      borderColor: isDarkMode ? '#8b7ff0' : config.colors.primary,
      backgroundColor: isDarkMode ? 'rgba(106,90,205,0.15)' : '#fff',
    },
    detailsBtnText: {
      fontSize: 13,
      fontWeight: '700',
      color: isDarkMode ? '#c9c2ff' : config.colors.primary,
    },
    devider: {
      width: '100%',
      height: 1,
      backgroundColor: 'lightgrey',
      marginVertical: 10
    },
    columnWrapper: {
      justifyContent: 'space-between', // Distribute items evenly in each row
      marginBottom: 10, // Add space between rows  
      flex: 1
    },
    itemContainer: {
      alignItems: 'flex-start',
      borderRadius: 10,
      paddingVertical: 10,
      // backgroundColor: config.colors.primary,
      width: '99%',
      // marginBottom: !config.isNoman ? 10 : 10,
      // ...(!config.isNoman && {
      //   borderWidth: 5,
      //   borderColor: config.colors.hasBlockGreen,
      // }),
    },
    editButton: {
      backgroundColor: "#3498db",
      paddingVertical: 5,
      paddingHorizontal: 10,
      borderRadius: 5,
      marginTop: 5,
      alignSelf: "flex-end",
    },
    editButtonText: {
      color: "#fff",
      fontSize: 12,
      fontWeight: 'bold',
    },
    modalContainer: {
      backgroundColor: "#fff",
      padding: 20,
      borderRadius: 10,
      width: '80%',
      alignSelf: 'center', // Centers the modal horizontally
      position: 'absolute',
      top: '50%', // Moves modal halfway down the screen
      left: '10%', // Centers horizontally considering width: '80%'
      transform: [{ translateY: -150 }], // Adjusts for perfect vertical centering
      justifyContent: 'center',
      // alignItems: 'center',
      elevation: 5, // Adds a shadow on Android
      shadowColor: "#000",
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.25,
      shadowRadius: 4,
    }
    ,
    modalTitle: {
      fontSize: 18,
      fontWeight: 'bold',
      marginBottom: 10,
    },
    input: {
      borderWidth: 1,
      borderColor: "#ccc",
      padding: 8,
      marginVertical: 5,
      borderRadius: 5,
    },
    saveButton: {
      backgroundColor: "#2ecc71",
      paddingVertical: 10,
      borderRadius: 5,
      marginTop: 10,
    },
    saveButtonText: {
      color: "#fff",
      fontSize: 14,
      fontWeight: 'bold',
      textAlign: "center",
    },
    cencelButton: {
      backgroundColor: "red",
      paddingVertical: 10,
      borderRadius: 5,
      marginTop: 10,
    },
    rarity: {
      backgroundColor: config.colors.primary,
      paddingVertical: 1
      ,
      paddingHorizontal: 5,
      borderRadius: 5,
      color: 'white',
      fontSize: 12
    },
    headertext: {
      backgroundColor: config.colors.primary,
      paddingVertical: 1,
      paddingHorizontal: 5,
      borderRadius: 5,
      color: 'white',
      fontSize: 10,
      justifyContent: 'center',
      alignItems: 'center',
      alignSelf: "flex-start",
      marginRight: 10

    },
    pointsBox: {
      width: '49%', // Ensures even spacing
      backgroundColor: isDarkMode ? '#34495E' : '#CCCCFF', // Dark: darker contrast, Light: White
      borderRadius: 8,
      // alignItems: 'center',
      padding: 10,
    },
    rowcenter: {
      flexDirection: 'row',
      // justifyContent:'center',
      alignItems: 'center',
      fontSize: 12,
      marginTop: 5,

    },
    menuContainer: {
      alignSelf: "center",
    },
    filterButton: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: config.colors.primary,
      paddingVertical: 10,
      paddingHorizontal: 15,
      borderRadius: 8,
    },
    filterText: {
      color: "white",
      fontSize: 14,
      fontWeight: 'bold',
      marginRight: 5,
    },
    filterOptionText: {
      fontSize: 14,
      padding: 10,
      color: "#333",
    },
    selectedOption: {
      fontWeight: 'bold',
      color: "#34C759",
    },
    adContainer: {
      // backgroundColor: '#F5F5F5', // Light background color for the ad
      paddingHorizontal: 15,
      borderRadius: 10,
      marginBottom: 15,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      borderWidth: 1,

    },
    adContent: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-start', // Aligns text and image in a row
    },
    adIcon: {
      width: 50,
      height: 50,
      borderRadius: 5,
      marginRight: 15,
    },
    adTitle: {
      fontSize: 18,
      fontWeight: 'bold',
      color: '#333',
      // marginBottom: 5, // Adds space below the title
    },
    tryNowText: {
      fontSize: 14,

      color: config.colors.primary, // Adds a distinct color for the "Try Now" text
      // marginTop: 5, // Adds space between the title and the "Try Now" text
    },
    downloadButton: {
      backgroundColor: '#34C759',
      paddingVertical: 8,
      paddingHorizontal: 15,
      borderRadius: 5,
      // marginTop: 10, // Adds spacing between the text and the button
    },
    downloadButtonText: {
      color: 'white',
      fontSize: 14,
      fontWeight: 'bold',
    },
    selectedPetsSection: {
      paddingHorizontal: 8,
      paddingTop: 4,
      paddingBottom: 2,
    },
    selectedPetsHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 4,
    },
    selectedPetsTitle: {
      fontSize: 13,
      fontWeight: '700',
      color: isDarkMode ? '#ffffff' : '#111827',
    },
    selectedPetsCount: {
      fontSize: 11,
      fontWeight: '600',
      color: isDarkMode ? '#9ca3af' : '#6b7280',
    },
    selectedPetsList: {
      paddingVertical: 4,
    },
    selectedPetCard: {
      width: 40,
      marginRight: 8,
      borderRadius: 10,
      padding: 6,
      backgroundColor: isDarkMode ? '#1f2933' : '#ffffff',
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.1,
      shadowRadius: 2,
      elevation: 2,
      justifyContent: 'center',
      alignItems: 'center'
    },
    selectedPetImage: {
      width: 20,
      height: 20,
      borderRadius: 8,
      marginBottom: 1,
      backgroundColor: isDarkMode ? '#111827' : '#f3f4f6',
    },
    selectedPetName: {
      fontSize: 8,
      fontWeight: '500',
      color: isDarkMode ? '#e5e7eb' : '#111827',
    },
    removePetButton: {
      position: 'absolute',
      top: 1,
      right: 1,
      width: 10,
      height: 10,
      borderRadius: 9,
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: 'rgba(0,0,0,0.6)',
    },
    // ── Alternate (non-Noman) styles ──
    altCard: {
      backgroundColor: isDarkMode ? '#152238' : '#ffffff',
      borderRadius: 14,
      padding: 12,
      marginBottom: 10,
      borderLeftWidth: 4,
      borderLeftColor: config.colors.primary,
    },
    altCardTop: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: 8,
    },
    altCardIcon: {
      width: 46,
      height: 46,
      borderRadius: 10,
      marginRight: 10,
    },
    altCardNameWrap: {
      flex: 1,
    },
    altCardName: {
      fontSize: 15,
      fontWeight: 'bold',
      color: isDarkMode ? '#fff' : '#000',
    },
    altCardPriceRow: {
      flexDirection: 'row',
      marginTop: 2,
    },
    altCardPriceText: {
      fontSize: 10,
      color: isDarkMode ? '#aaa' : '#666',
    },
    altRarityPill: {
      backgroundColor: config.colors.secondary,
      borderRadius: 10,
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    altRarityText: {
      color: 'white',
      fontSize: 10,
      fontWeight: 'bold',
    },
    altStatsRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginBottom: 6,
      gap: 6,
    },
    altStatPill: {
      flex: 1,
      backgroundColor: isDarkMode ? '#1a2d4a' : '#f5f5f5',
      borderRadius: 8,
      paddingVertical: 6,
      paddingHorizontal: 8,
      alignItems: 'center',
    },
    altStatLabel: {
      fontSize: 8,
      fontWeight: 'bold',
      color: config.colors.primary,
      marginBottom: 2,
    },
    altStatValue: {
      fontSize: 10,
      fontWeight: '600',
      color: isDarkMode ? '#fff' : '#000',
    },
    altTypeRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      backgroundColor: isDarkMode ? '#1a2d4a' : '#e8f0fe',
      borderRadius: 8,
      padding: 8,
      marginTop: 4,
    },
    altTypeLabel: {
      fontSize: 10,
      fontWeight: 'bold',
      color: config.colors.primary,
    },
    altTypeValue: {
      fontWeight: '500',
      color: isDarkMode ? '#ccc' : '#444',
    },
    altSelectRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginTop: 8,
      gap: 8,
    },
    altSelectBtn: {
      flex: 1,
      backgroundColor: config.colors.hasBlockGreen,
      borderRadius: 10,
      paddingVertical: 8,
      alignItems: 'center',
    },
    altSelectText: {
      color: 'white',
      fontWeight: 'bold',
      fontSize: 12,
    },
  });


export default ValueScreen;
