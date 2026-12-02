import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Button from '../components/Button';
import EmptyState from '../components/EmptyState';
import ErrorBanner from '../components/ErrorBanner';
import ErrorState from '../components/ErrorState';
import FilterChips from '../components/FilterChips';
import LoadingState from '../components/LoadingState';
import ScreenHeader from '../components/ScreenHeader';
import SearchBar from '../components/SearchBar';
import StudentRow from '../components/StudentRow';
import { ASSESSMENT_TYPE_KEYS, FILTER_BY_KEY, GRADEBOOK_FILTERS, SEARCH_DEBOUNCE_MS, WORK_STATUS_KEYS } from '../constants/gradebook';
import { MIN_TOUCH, colors, radius, spacing, tones, type } from '../constants/theme';
import { useCourse } from '../hooks/CourseProvider';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useGradebook } from '../hooks/useGradebook';
import { useLargeText } from '../hooks/useLargeText';
import { pluralize, prettifyAssessmentId } from '../utils/format';
import { getStatusMeta } from '../utils/status';

export default function GradebookScreen({ navigation, route }) {
  const [searchText, setSearchText] = useState('');
  const [filterKey, setFilterKey] = useState('all');
  const [workFilter, setWorkFilter] = useState(null); // set by Ask Class, e.g. { status: 'missing', assessmentId: 'quiz-5' }
  const [expandedIds, setExpandedIds] = useState(() => new Set());
  const stacked = useLargeText();
  const { assessmentsById } = useCourse();

  // The Overview screen can deep-link into a filter (e.g. "Review students below 60%").
  const requestedFilter = route.params?.filter;
  const requestNonce = route.params?.nonce;
  // Ask Class can also ask for one kind of work (missing / pending / late), optionally on one assessment.
  const requestedStatus = route.params?.status;
  const requestedAssessmentId = route.params?.assessmentId;
  const requestedAssessmentType = route.params?.assessmentType;
  const requestedBelowGrade = route.params?.belowGrade;
  useEffect(() => {
    if (requestedStatus && WORK_STATUS_KEYS.includes(requestedStatus)) {
      setWorkFilter({
        status: requestedStatus,
        assessmentId: requestedAssessmentId || null,
        assessmentType: ASSESSMENT_TYPE_KEYS.includes(requestedAssessmentType) ? requestedAssessmentType : null,
        belowGrade: Number.isFinite(requestedBelowGrade) && requestedBelowGrade >= 0 && requestedBelowGrade <= 100 ? requestedBelowGrade : null,
      });
      setFilterKey('all');
      setSearchText('');
    } else if (requestedFilter && FILTER_BY_KEY[requestedFilter]) {
      setWorkFilter(null);
      setFilterKey(requestedFilter);
      setSearchText('');
    }
  }, [requestedFilter, requestedStatus, requestedAssessmentId, requestedAssessmentType, requestedBelowGrade, requestNonce]);

  const search = useDebouncedValue(searchText.trim(), SEARCH_DEBOUNCE_MS);
  const { status, items, pagination, error, isRefreshing, refreshError, isLoadingMore, loadMoreError, retry, refresh, loadMore } =
    useGradebook({ search, filterKey, workFilter });

  const openStudent = useCallback((student) => navigation.navigate('StudentDetail', { student }), [navigation]);

  const toggleExpanded = useCallback((id) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const renderItem = useCallback(
    ({ item }) => (
      <StudentRow
        student={item}
        assessmentsById={assessmentsById}
        expanded={expandedIds.has(item.id)}
        onToggle={toggleExpanded}
        onOpen={openStudent}
        stacked={stacked}
      />
    ),
    [assessmentsById, expandedIds, toggleExpanded, openStudent, stacked],
  );

  const selectFilter = useCallback((key) => {
    setWorkFilter(null);
    setFilterKey(key);
  }, []);

  const resetFilters = () => {
    setSearchText('');
    setFilterKey('all');
    setWorkFilter(null);
  };

  const workFilterLabel = workFilter
    ? [
        workFilter.assessmentId
          ? (assessmentsById[workFilter.assessmentId]?.name ?? prettifyAssessmentId(workFilter.assessmentId))
          : workFilter.assessmentType
            ? `Any ${workFilter.assessmentType}`
            : 'Any assessment',
        getStatusMeta(workFilter.status).label,
        ...(workFilter.belowGrade !== null && workFilter.belowGrade !== undefined ? [`Below ${workFilter.belowGrade}%`] : []),
      ].join(' · ')
    : null;

  const filtering = filterKey !== 'all' || workFilter !== null || searchText.trim() !== '';
  const total = pagination?.total ?? 0;

  // Kept as an element (not an inline component) so the search field keeps focus while typing.
  const header = useMemo(
    () => (
      <View style={styles.controls}>
        <SearchBar value={searchText} onChangeText={setSearchText} />
        <FilterChips options={GRADEBOOK_FILTERS} selectedKey={workFilter ? null : filterKey} onSelect={selectFilter} />
        {workFilterLabel ? (
          <View style={styles.workFilter}>
            <Text style={styles.workFilterText}>Filtered by Ask Class: {workFilterLabel}</Text>
            <Pressable
              onPress={() => setWorkFilter(null)}
              accessibilityRole="button"
              accessibilityLabel="Clear Ask Class filter"
              style={styles.workFilterClear}
            >
              <Text style={styles.workFilterClearText}>Clear</Text>
            </Pressable>
          </View>
        ) : null}
        {refreshError ? (
          <ErrorBanner message="Couldn't refresh. Showing the students already loaded." onRetry={refresh} />
        ) : null}
        {status === 'ready' ? (
          <Text style={styles.count} accessibilityLiveRegion="polite">
            {total === 0 ? 'No matching students' : `Showing ${items.length} of ${pluralize(total, 'student')}`}
          </Text>
        ) : null}
      </View>
    ),
    [searchText, filterKey, workFilterLabel, selectFilter, refreshError, refresh, status, total, items.length],
  );

  let empty = null;
  if (status === 'loading') {
    empty = <LoadingState message="Loading students…" />;
  } else if (status === 'error') {
    empty = <ErrorState title="Couldn't load students" error={error} onRetry={retry} />;
  } else if (items.length === 0) {
    empty = (
      <EmptyState
        title="No students found"
        message={filtering ? 'Try a different name or filter.' : 'There are no students to show.'}
        actionLabel={filtering ? 'Clear search and filters' : undefined}
        onAction={resetFilters}
      />
    );
  }

  let footer = null;
  if (status === 'ready' && items.length > 0) {
    if (isLoadingMore) {
      footer = (
        <View style={styles.footer} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.accent} />
          <Text style={styles.footerText}>Loading more students…</Text>
        </View>
      );
    } else if (loadMoreError) {
      footer = (
        <View style={styles.footerError}>
          <ErrorBanner message="Couldn't load more students. The ones above are still available." onRetry={() => loadMore({ force: true })} />
        </View>
      );
    } else if (pagination?.hasNextPage) {
      footer = (
        <View style={styles.footer}>
          <Button label="Load more students" variant="secondary" onPress={() => loadMore({ force: true })} />
        </View>
      );
    } else {
      footer = (
        <View style={styles.footer}>
          <Text style={styles.footerText}>All {pluralize(total, 'student')} loaded</Text>
        </View>
      );
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenHeader title="Gradebook" subtitle="Tap a student for details" />
      <FlatList
        data={items}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderItem}
        extraData={expandedIds}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        onEndReached={() => loadMore()}
        onEndReachedThreshold={0.5}
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={refresh} tintColor={colors.accent} colors={[colors.accent]} />}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={8}
        windowSize={7}
        contentContainerStyle={styles.listContent}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  listContent: { paddingBottom: spacing.xxl },
  controls: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, gap: spacing.md },
  count: { ...type.captionStrong },
  workFilter: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
    backgroundColor: tones.info.bg,
    borderColor: tones.info.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingLeft: spacing.md,
  },
  workFilterText: { ...type.captionStrong, color: tones.info.fg, flexShrink: 1, paddingVertical: spacing.sm },
  workFilterClear: { minHeight: MIN_TOUCH, minWidth: MIN_TOUCH, paddingHorizontal: spacing.md, justifyContent: 'center', marginLeft: 'auto' },
  workFilterClearText: { ...type.bodyStrong, color: tones.info.fg },
  footer: { padding: spacing.lg, alignItems: 'center', gap: spacing.sm },
  footerText: { ...type.caption, textAlign: 'center' },
  footerError: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
});
